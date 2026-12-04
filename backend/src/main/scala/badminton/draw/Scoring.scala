package badminton.draw

/** How games are scored. Each event has a format for flights and one for a round robin (CLAUDE.md). */
final case class ScoreFormat(games: Int, points: Int, extension: Boolean):
  require(games == 1 || games == 3, "games must be 1 or 3")
  def gamesToWin: Int = games / 2 + 1

  /** With extension a game is won by 2, but ends at this score at the latest: 30 for games to 21, 21 for
    * games to 15 (and up to 15 points: points + 6; above: points + 9, never past 30).
    */
  def cap: Int =
    if points >= 30 then points
    else if points <= 15 then math.min(30, points + 6)
    else math.min(30, points + 9)

  /** When players change ends: half the points, rounded up (30 -> 15, 21 -> 11, 15 -> 8); in a best of 3 also
    * after each game, with the halfway change in game 3 only.
    */
  def halfway: Int = (points + 1) / 2
  def changeEnds: String =
    if games == 1 then s"Change ends at $halfway"
    else s"Change ends after each game, and at $halfway in game 3"

  def describe: String =
    val g = if games == 1 then "1 game" else "Best of 3"
    val ext = if extension then s"win by 2, max $cap" else "no extension"
    s"$g · $points points · $ext"

object ScoreFormat:
  val Standard: ScoreFormat = ScoreFormat(3, 21, extension = true)

  /** U13 / U17 flights default: best of 3 to 15, win by 2, max 21. */
  val Junior: ScoreFormat = ScoreFormat(3, 15, extension = true)

  /** Round robin default: 1 game to 30, first to 30 wins. */
  val RoundRobin: ScoreFormat = ScoreFormat(1, 30, extension = false)

  /** Default flights format for an event by its age rule: 15 points for juniors (under 17 or younger). */
  def flightsFor(underAge: Option[Int]): ScoreFormat = if underAge.exists(_ <= 17) then Junior else Standard

object Scoring:

  /** None if the game score is a valid finished game, otherwise the reason. */
  def gameError(f: ScoreFormat, a: Int, b: Int): Option[String] =
    val (hi, lo) = (math.max(a, b), math.min(a, b))
    if a < 0 || b < 0 then Some("Scores cannot be negative.")
    else if f.extension then
      val ok = (hi == f.points && lo <= f.points - 2) ||
        (hi > f.points && hi < f.cap && hi - lo == 2) ||
        (hi == f.cap && lo >= f.cap - 2 && lo <= f.cap - 1)
      Option.unless(ok)(
        s"$a–$b is not a finished game: first to ${f.points}; from ${f.points - 1}-all a 2-point lead wins, " +
          s"and ${f.cap} ends the game."
      )
    else
      Option.unless(hi == f.points && lo < f.points)(
        s"$a–$b is not a finished game: the game ends as soon as one side reaches ${f.points}."
      )

  /** Validates a whole match. Returns the winning side, or what is wrong. */
  def winner(f: ScoreFormat, games: List[(Int, Int)]): Either[String, Side] =
    if games.isEmpty then Left("Enter the score of at least one game.")
    else
      val errors =
        games.zipWithIndex.flatMap((g, i) => gameError(f, g._1, g._2).map(e => s"Game ${i + 1}: $e"))
      if errors.nonEmpty then Left(errors.head)
      else
        var a = 0
        var b = 0
        var extra = false
        games.foreach { (x, y) =>
          if a == f.gamesToWin || b == f.gamesToWin then extra = true
          if x > y then a += 1 else b += 1
        }
        if extra then Left("The match was already won before the last game entered.")
        else if a == f.gamesToWin then Right(Side.A)
        else if b == f.gamesToWin then Right(Side.B)
        else
          Left(s"The match is not finished: a side needs ${f.gamesToWin} game${
              if f.gamesToWin > 1 then "s" else ""
            }.")

/** Round robin standings: total points scored, then head-to-head (CLAUDE.md). */
object Standings:
  final case class Played(a: Long, b: Long, games: List[(Int, Int)], winner: Side)
  final case class Row(
      entryId: Long,
      rank: Int,
      played: Int,
      won: Int,
      lost: Int,
      pointsFor: Int,
      pointsAgainst: Int
  )

  def compute(entries: List[Long], results: List[Played]): List[Row] =
    val active = entries.toSet
    val counted = results.filter(r => active(r.a) && active(r.b))
    def stats(id: Long) =
      val mine = counted.filter(r => r.a == id || r.b == id)
      val pf = mine.map(r => r.games.map(g => if r.a == id then g._1 else g._2).sum).sum
      val pa = mine.map(r => r.games.map(g => if r.a == id then g._2 else g._1).sum).sum
      val won = mine.count(r => (r.winner == Side.A && r.a == id) || (r.winner == Side.B && r.b == id))
      Row(id, 0, mine.size, won, mine.size - won, pf, pa)

    def beat(x: Long, y: Long): Option[Boolean] =
      counted.find(r => Set(r.a, r.b) == Set(x, y)).map(r => (r.winner == Side.A) == (r.a == x))

    val rows = entries.map(stats)
    // Group by total points; break two-way ties by head-to-head; larger or unbreakable ties share a rank.
    val grouped = rows.groupBy(_.pointsFor).toList.sortBy(-_._1)
    var next = 1
    grouped.flatMap { (_, tied) =>
      val ordered: List[(Row, Int)] = tied match
        case List(x, y) =>
          beat(x.entryId, y.entryId) match
            case Some(true)  => List(x -> next, y -> (next + 1))
            case Some(false) => List(y -> next, x -> (next + 1))
            case None        => List(x -> next, y -> next)
        case many => many.sortBy(_.entryId).map(_ -> next)
      next += tied.size
      ordered.map((r, rank) => r.copy(rank = rank))
    }
