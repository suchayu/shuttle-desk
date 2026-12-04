package badminton.draw

/** A match slot in a draw before any results: who plays (round 1, round robin) or where players come from. */
final case class MatchSpec(
    code: String,
    stage: String, // R1, A, B, C, D or RR
    round: Int,
    position: Int,
    sideA: Option[Long],
    sideB: Option[Long],
    sourceA: Option[String], // "W:R1-3" = winner of match R1-3, "L:A2-1" = loser of A2-1
    sourceB: Option[String]
)

object Seeding:
  final case class Seedable(id: Long, teamLevel: Int, regOrder: Int, clubs: Set[String])

  /** Strongest team first; earlier registration wins ties. */
  def byLevel(entries: List[Seedable]): List[Seedable] = entries.sortBy(e => (-e.teamLevel, e.regOrder))

/** A/B/C/D flights for 8 or more entries (rules in CLAUDE.md).
  *
  * Round 1: winners to Flight A, losers to Flight C. Round 2 in A: losers drop to B. Round 2 in C: losers
  * drop to D. Round 3 onward: knockout inside each flight. Seeds sit in standard bracket positions so the top
  * two seeds can only meet in the Flight A final.
  */
object FlightDraw:
  val MinEntries = 8

  def bracketSize(n: Int): Int =
    var s = 8
    while s < n do s *= 2
    s

  /** Events with more than this many entries also play a third-place match in Flight A (Excel 32 sheet). */
  val ThirdPlaceAbove = 16

  /** Code of the Flight A third-place match (semi-final losers). */
  val ThirdPlaceCode = "A-3RD"

  /** Seeds line by line down the bracket, as in the Excel generic brackets, e.g. 8 -> 1, 8, 5, 4, 3, 6, 7, 2.
    * Each pair of lines is a round-1 match. Seeds 1 and 2 are at the top and bottom, so they can only meet in
    * the final; each seed's round-1 opponent is (size + 1 - seed).
    */
  def bracketPositions(size: Int): List[Int] =
    if size == 2 then List(1, 2)
    else
      bracketPositions(size / 2).zipWithIndex.flatMap { (x, i) =>
        val other = size + 1 - x
        if i % 2 == 0 then List(x, other) else List(other, x)
      }

  def byesNeeded(n: Int): Int = bracketSize(n) - n

  /** @param seeded entries in seed order; @param byes entries the admin chose to get a round-1 bye. */
  def build(seeded: List[Long], byes: Set[Long]): Either[String, List[MatchSpec]] =
    val n = seeded.size
    if n < MinEntries then Left(s"Flights need at least $MinEntries entries; this event has $n.")
    else
      val size = bracketSize(n)
      val needed = size - n
      val chosen = if byes.isEmpty then seeded.take(needed) else seeded.filter(byes)
      if chosen.size != needed then
        Left(
          s"A bracket of $size for $n entries needs exactly $needed byes; ${chosen.size} are marked. " +
            "Add or remove byes, or clear them all to give byes to the top seeds."
        )
      else
        // Players with a bye take the top seed slots, so their round-1 opponent slot is empty.
        val slots = chosen ++ seeded.filterNot(chosen.toSet)
        def slot(seed: Int): Option[Long] = slots.lift(seed - 1)

        val r1 = bracketPositions(size).grouped(2).toList.zipWithIndex.map { case (List(a, b), i) =>
          MatchSpec(s"R1-${i + 1}", "R1", 1, i + 1, slot(a), slot(b), None, None)
        }

        def layer(stage: String, round: Int, count: Int, from: String, kind: String): List[MatchSpec] =
          (1 to count).toList.map { j =>
            MatchSpec(
              s"$stage$round-$j",
              stage,
              round,
              j,
              None,
              None,
              Some(s"$kind:$from-${2 * j - 1}"),
              Some(s"$kind:$from-${2 * j}")
            )
          }

        val a2 = layer("A", 2, size / 4, "R1", "W")
        val c2 = layer("C", 2, size / 4, "R1", "L")

        def flight(stage: String, from: String, kind: String): List[MatchSpec] =
          var count = size / 8
          var round = 3
          val first = layer(stage, round, count, from, kind)
          val rest = List.newBuilder[MatchSpec]
          while count > 1 do
            count /= 2
            round += 1
            rest ++= layer(stage, round, count, s"$stage${round - 1}", "W")
          first ++ rest.result()

        val flightA = flight("A", "A2", "W")
        // More than 16 entries: the Flight A semi-final losers play for third place (same round as the final).
        val thirdPlace =
          if n <= ThirdPlaceAbove then Nil
          else
            val finalRound = flightA.map(_.round).max
            List(
              MatchSpec(
                ThirdPlaceCode,
                "A",
                finalRound,
                2,
                None,
                None,
                Some(s"L:A${finalRound - 1}-1"),
                Some(s"L:A${finalRound - 1}-2")
              )
            )

        Right(
          r1 ++ a2 ++ c2 ++ flightA ++ thirdPlace ++ flight("B", "A2", "L") ++ flight("C", "C2", "W") ++
            flight("D", "C2", "L")
        )

  /** Round-1 pairs as the admin will see them before locking, with same-club warnings. */
  def preview(specs: List[MatchSpec]): List[(Option[Long], Option[Long])] =
    specs.filter(_.stage == "R1").map(m => (m.sideA, m.sideB))

/** Everyone plays everyone once (circle method); with an odd number, one entry sits out each round. */
object RoundRobin:
  def build(entries: List[Long]): List[MatchSpec] =
    if entries.size < 2 then Nil
    else
      val slots: Vector[Option[Long]] =
        (entries.map(Some(_)) ++ (if entries.size % 2 == 1 then List(None) else Nil)).toVector
      val n = slots.size
      (0 until n - 1).toList.flatMap { r =>
        // Keep slot 0 fixed and rotate the rest one place per round.
        val rotated = slots.head +: (slots.tail.takeRight(r) ++ slots.tail.dropRight(r))
        (0 until n / 2).toList
          .flatMap(i =>
            (rotated(i), rotated(n - 1 - i)) match
              case (Some(a), Some(b)) => Some((a, b))
              case _                  => None
          )
          .zipWithIndex
          .map { case ((a, b), k) =>
            MatchSpec(s"RR-${r + 1}-${k + 1}", "RR", r + 1, k + 1, Some(a), Some(b), None, None)
          }
      }
