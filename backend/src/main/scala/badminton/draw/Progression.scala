package badminton.draw

enum Side:
  case A, B

/** Who is in a slot: a known entry, nobody ever (a bye), not decided yet, or an empty place. */
enum Slot:
  case Filled(entryId: Long)
  case Empty
  case Unknown

  /** An empty place waiting for the admin to fill it (real-wins routing): never turned into a bye. */
  case Open

/** What the progression engine needs to know about a stored match. */
final case class MatchState(
    code: String,
    round: Int,
    position: Int,
    sourceA: Option[String],
    sourceB: Option[String],
    sideA: Option[Long],
    sideB: Option[Long],
    manualA: Boolean,
    manualB: Boolean,
    winner: Option[Side],
    /** The admin left this place empty (moved its player away); only with a manual side. */
    openA: Boolean = false,
    openB: Boolean = false
)

final case class Resolved(code: String, a: Slot, b: Slot, winner: Slot, loser: Slot):
  def isBye: Boolean = (a, b) match
    case (Slot.Filled(_), Slot.Empty) | (Slot.Empty, Slot.Filled(_)) => true
    case _                                                           => false
  def isVoid: Boolean = a == Slot.Empty && b == Slot.Empty
  def playable: Boolean = (a, b) match
    case (Slot.Filled(_), Slot.Filled(_)) => true
    case _                                => false

/** A player who drops to a lower flight but finds no empty place there: the admin places them. */
final case class Unplaced(entryId: Long, flight: String, from: String)

final case class Resolution(matches: Map[String, Resolved], unplaced: List[Unplaced])

/** Works out who plays in every match from the round-1 draw and the results so far. Pure.
  *
  * Fixed routing (draws locked before real-wins routing): each place is filled from its source, e.g. "L:A2-1"
  * is always the loser of A2-1, and a bye leaves a bye.
  *
  * Real-wins routing (as in the Excel generic brackets): byes don't count as wins. A loser in Flight A (round
  * 1 included) with no real win drops to C, with one real win to B; a loser in C with no real win drops to D;
  * everyone else is out. The player takes their planned place if it is free (the place fed by the match they
  * lost, or the one kept from their own bye), else the first empty place in that flight from the top, else
  * they are listed as unplaced for the admin. A place nobody comes to stays empty ([[Slot.Open]]); no byes
  * are given automatically.
  */
object Progression:

  def resolve(matches: List[MatchState], realWins: Boolean = false): Map[String, Resolved] =
    run(matches, realWins).matches

  /** The flight a match belongs to; round 1 counts as Flight A. */
  def flightOf(code: String): String = if code.startsWith("R1") then "A" else code.take(1)

  /** Most real wins a player may have to drop into each flight. */
  private val maxWins = Map("C" -> 0, "D" -> 0, "B" -> 1)

  /** Where a loser drops: from A with 0 real wins to C, with 1 to B; from C with 0 to D. */
  def dropTarget(flight: String, wins: Int): Option[String] = (flight, wins) match
    case ("A", 0) => Some("C")
    case ("A", 1) => Some("B")
    case ("C", 0) => Some("D")
    case _        => None

  def run(matches: List[MatchState], realWins: Boolean = false): Resolution =
    type Key = (String, Side)
    val sorted = matches.sortBy(m => (m.round, m.code))
    val order = sorted.map(_.code).zipWithIndex.toMap

    /** The match a place's loser drops in from ("L:R1-3" in Flight C); None for fixed places. */
    def dropSource(m: MatchState, src: Option[String]): Option[String] =
      src
        .filter(s => realWins && s.startsWith("L:") && flightOf(s.drop(2)) != flightOf(m.code))
        .map(_.drop(2))
    def manual(m: MatchState, s: Side) = if s == Side.A then m.manualA else m.manualB

    /** Places losers drop into, top to bottom (round, then position); places the admin set are left out. */
    val dropPlaces: List[(Key, MatchState, String)] =
      sorted
        .flatMap(m =>
          List(Side.A -> m.sourceA, Side.B -> m.sourceB).flatMap((s, src) =>
            dropSource(m, src).filterNot(_ => manual(m, s)).map(from => ((m.code, s), m, from))
          )
        )
        .sortBy((k, m, _) => (m.round, m.position, k._2.ordinal))

    val done = scala.collection.mutable.Map.empty[String, Resolved]
    val wins = scala.collection.mutable.Map.empty[Long, Int].withDefaultValue(0)
    val claims = scala.collection.mutable.Map.empty[Key, Long]
    val reserved = scala.collection.mutable.Map.empty[Key, Long]
    val free = scala.collection.mutable.Set.empty[Key]
    val unplaced = List.newBuilder[Unplaced]

    def placesFrom(code: String) = dropPlaces.filter(_._3 == code)

    /** Matches (order, flight) where the admin put each entry by hand: a player already placed later isn't
      * dropped again.
      */
    val placedByHand: Map[Long, List[(Int, String)]] =
      sorted
        .flatMap(m =>
          (Option.when(m.manualA)(m.sideA).flatten.toList ++ Option.when(m.manualB)(m.sideB).flatten.toList)
            .map(_ -> (order(m.code), flightOf(m.code)))
        )
        .groupMap(_._1)(_._2)

    /** A place set by hand in flight `f` takes the place of a drop to `t`, unless the player reaches `f`
      * later from `t` (a hand place in D doesn't replace the drop from A to C: they play in C first).
      */
    def replacesDrop(t: String, f: String) = !(t == "C" && f == "D")
    def freeUp(k: Key): Unit =
      reserved -= k; if !claims.contains(k) then free += k

    /** The loser `e` of the played match `x` drops to a lower flight, or is out. */
    def drop(e: Long, x: MatchState): Unit =
      val natural = placesFrom(x.code)
      def alreadyPlaced(t: String) =
        placedByHand.getOrElse(e, Nil).exists((o, f) => o > order(x.code) && replacesDrop(t, f))
      dropTarget(flightOf(x.code), wins(e)).filterNot(alreadyPlaced).foreach { t =>
        def open(k: Key, m: MatchState) =
          m.code.startsWith(t) && order(m.code) > order(x.code) && !claims.contains(k)
        val planned = natural.find((k, m, _) => open(k, m))
        val keptPlace = dropPlaces.find((k, m, _) => reserved.get(k).contains(e) && open(k, m))
        val firstEmpty = dropPlaces.find((k, m, _) => free(k) && !reserved.contains(k) && open(k, m))
        planned.orElse(keptPlace).orElse(firstEmpty) match
          case Some((k, _, _)) =>
            claims(k) = e
            free -= k
            reserved -= k
          case None => unplaced += Unplaced(e, t, x.code)
      }
      natural.foreach((k, _, _) => freeUp(k))
      reserved.filter(_._2 == e).keys.toList.foreach(freeUp)

    sorted.foreach { m =>
      def side(s: Side, source: Option[String], stored: Option[Long], manual: Boolean, open: Boolean): Slot =
        if manual || source.isEmpty then if open then Slot.Open else stored.fold(Slot.Empty)(Slot.Filled(_))
        else if dropSource(m, source).isDefined then
          val k = (m.code, s)
          claims.get(k) match
            case Some(e)                      => Slot.Filled(e)
            case None if reserved.contains(k) => Slot.Unknown
            case None if free(k)              => Slot.Open
            case None                         => Slot.Unknown
        else
          val Array(kind, from) = source.get.split(":", 2)
          done.get(from) match
            case Some(r) => if kind == "W" then r.winner else r.loser
            case None    => Slot.Unknown

      val a = side(Side.A, m.sourceA, m.sideA, m.manualA, m.openA)
      val b = side(Side.B, m.sourceB, m.sideB, m.manualB, m.openB)
      val (w, l) = (a, b) match
        case (Slot.Filled(x), Slot.Filled(y)) =>
          m.winner match
            case Some(Side.A) => (Slot.Filled(x), Slot.Filled(y))
            case Some(Side.B) => (Slot.Filled(y), Slot.Filled(x))
            case None         => (Slot.Unknown, Slot.Unknown)
        case (Slot.Filled(x), Slot.Empty) => (Slot.Filled(x), Slot.Empty)
        case (Slot.Empty, Slot.Filled(y)) => (Slot.Filled(y), Slot.Empty)
        case (Slot.Empty, Slot.Empty)     => (Slot.Empty, Slot.Empty)
        case _                            => (Slot.Unknown, Slot.Unknown)
      done(m.code) = Resolved(m.code, a, b, w, l)

      if realWins then
        (w, l) match
          case (Slot.Filled(winner), Slot.Filled(loser)) =>
            drop(loser, m)
            wins(winner) += 1
            // A place kept for a player who now has too many real wins to drop there is free for others.
            reserved
              .filter((k, e) => e == winner && wins(winner) > maxWins.getOrElse(k._1.take(1), 0))
              .keys
              .toList
              .foreach(freeUp)
          case (Slot.Filled(p), Slot.Empty) =>
            // A bye: the place its loser would have taken is kept for the player, in case they lose their
            // first real match.
            placesFrom(m.code).foreach((k, _, _) => reserved(k) = p)
          case (Slot.Empty, Slot.Empty) => placesFrom(m.code).foreach((k, _, _) => freeUp(k))
          case _                        => ()
    }
    Resolution(done.toMap, unplaced.result())

  def entryOf(s: Slot): Option[Long] = s match
    case Slot.Filled(id) => Some(id)
    case _               => None
