package badminton.db

import badminton.draw.*
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*
import doobie.implicits.javatimedrivernative.*
import io.circe.parser.decode
import io.circe.syntax.*

import java.time.Instant

final case class MatchRow(
    id: Long,
    eventId: Long,
    code: String,
    stage: String,
    round: Int,
    position: Int,
    sideA: Option[Long],
    sideB: Option[Long],
    sourceA: Option[String],
    sourceB: Option[String],
    manualA: Boolean,
    manualB: Boolean,
    gamesJson: Option[String],
    winner: Option[String],
    walkover: Boolean,
    court: Option[Int],
    calledAt: Option[Instant],
    finishedAt: Option[Instant],
    needsReplay: Boolean,
    /** Who was in each place before a replacement from the wait list (to undo it). */
    replacedA: Option[Long],
    replacedB: Option[Long],
    /** The admin left the place empty (moved its player away), real-wins routing only. */
    openA: Boolean = false,
    openB: Boolean = false
) derives Read:
  def games: List[(Int, Int)] =
    gamesJson.flatMap(j => decode[List[List[Int]]](j).toOption).getOrElse(Nil).collect { case List(a, b) =>
      (a, b)
    }
  def winnerSide: Option[Side] = winner.map(Side.valueOf)
  def finished: Boolean = winner.isDefined
  def state: MatchState =
    MatchState(
      code,
      round,
      position,
      sourceA,
      sourceB,
      sideA,
      sideB,
      manualA,
      manualB,
      winnerSide,
      openA,
      openB
    )

final case class EventRow(
    id: Long,
    tournamentId: Long,
    code: String,
    name: String,
    maxEntries: Int,
    lockedAt: Option[Instant],
    format: Option[String],
    rrGames: Int,
    rrPoints: Int,
    rrExtension: Boolean,
    /** The day the event is played, if the admin set one. */
    playDate: Option[java.time.LocalDate],
    flGames: Int,
    flPoints: Int,
    flExtension: Boolean,
    /** "fixed" or "real_wins" (see V14): how losers move between flights. */
    routing: String = "fixed"
) derives Read:
  def locked: Boolean = lockedAt.isDefined
  def realWins: Boolean = routing == "real_wins"
  def roundRobinFormat: ScoreFormat = ScoreFormat(rrGames, rrPoints, rrExtension)
  def flightFormat: ScoreFormat = ScoreFormat(flGames, flPoints, flExtension)

  /** The format of the draw as locked: the round-robin or the flights settings. */
  def scoreFormat: ScoreFormat =
    if format.contains("RoundRobin") then roundRobinFormat else flightFormat

object MatchRepo:
  private val matchCols =
    fr"""id, event_id, code, stage, round, position, side_a, side_b, source_a, source_b, manual_a, manual_b,
         games::text, winner, walkover, court, called_at, finished_at, needs_replay, replaced_a, replaced_b,
         open_a, open_b"""

  def gamesJson(games: List[(Int, Int)]): String = games.map((a, b) => List(a, b)).asJson.noSpaces

  private val eventCols =
    fr"""id, tournament_id, code, name, max_entries, draw_locked_at, format, rr_games, rr_points, rr_extension,
          play_date, fl_games, fl_points, fl_extension, routing"""

  def event(eventId: Long): ConnectionIO[Option[EventRow]] =
    (fr"SELECT" ++ eventCols ++ fr"FROM events WHERE id = $eventId").query[EventRow].option

  def events(tid: Long): ConnectionIO[List[EventRow]] =
    (fr"SELECT" ++ eventCols ++ fr"FROM events WHERE tournament_id = $tid ORDER BY custom, id")
      .query[EventRow]
      .to[List]

  def forEvent(eventId: Long): ConnectionIO[List[MatchRow]] =
    (fr"SELECT" ++ matchCols ++ fr"FROM matches WHERE event_id = $eventId ORDER BY round, stage, position")
      .query[MatchRow]
      .to[List]

  def forTournament(tid: Long): ConnectionIO[List[MatchRow]] =
    (fr"SELECT" ++ matchCols ++
      fr"FROM matches WHERE event_id IN (SELECT id FROM events WHERE tournament_id = $tid) ORDER BY event_id, round, position")
      .query[MatchRow]
      .to[List]

  def get(id: Long): ConnectionIO[Option[MatchRow]] =
    (fr"SELECT" ++ matchCols ++ fr"FROM matches WHERE id = $id").query[MatchRow].option

  def insert(eventId: Long, specs: List[MatchSpec]): ConnectionIO[Unit] =
    Update[(Long, String, String, Int, Int, Option[Long], Option[Long], Option[String], Option[String])](
      """INSERT INTO matches (event_id, code, stage, round, position, side_a, side_b, source_a, source_b)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"""
    ).updateMany(
      specs.map(s => (eventId, s.code, s.stage, s.round, s.position, s.sideA, s.sideB, s.sourceA, s.sourceB))
    ).void

  def deleteForEvent(eventId: Long): ConnectionIO[Unit] =
    sql"DELETE FROM matches WHERE event_id = $eventId".update.run.void

  def setSides(id: Long, a: Option[Long], b: Option[Long]): ConnectionIO[Unit] =
    sql"UPDATE matches SET side_a = $a, side_b = $b WHERE id = $id".update.run.void

  def setManualSide(id: Long, side: Side, entry: Option[Long]): ConnectionIO[Unit] =
    (side match
      case Side.A => sql"UPDATE matches SET side_a = $entry, manual_a = true, open_a = false WHERE id = $id"
      case Side.B => sql"UPDATE matches SET side_b = $entry, manual_b = true, open_b = false WHERE id = $id"
    ).update.run.void

  /** The admin moved the player away and left the place empty (no bye; real-wins routing). */
  def setOpenSide(id: Long, side: Side): ConnectionIO[Unit] =
    (side match
      case Side.A => sql"UPDATE matches SET side_a = NULL, manual_a = true, open_a = true WHERE id = $id"
      case Side.B => sql"UPDATE matches SET side_b = NULL, manual_b = true, open_b = true WHERE id = $id"
    ).update.run.void

  /** A participant changed after the match was played: the result no longer applies. */
  def markReplay(id: Long, a: Option[Long], b: Option[Long]): ConnectionIO[Unit] =
    sql"""UPDATE matches SET side_a = $a, side_b = $b, games = NULL, winner = NULL, walkover = false,
          finished_at = NULL, needs_replay = true WHERE id = $id""".update.run.void

  def setResult(id: Long, games: List[(Int, Int)], winner: Side, walkover: Boolean): ConnectionIO[Unit] =
    val g: Option[String] = Option.when(games.nonEmpty)(gamesJson(games))
    sql"""UPDATE matches SET games = $g::jsonb, winner = ${winner.toString}, walkover = $walkover,
          finished_at = now(), court = NULL, needs_replay = false WHERE id = $id""".update.run.void

  def call(id: Long, court: Option[Int]): ConnectionIO[Unit] =
    val at: Option[Instant] = court.map(_ => Instant.now())
    sql"UPDATE matches SET court = $court, called_at = $at WHERE id = $id".update.run.void

  def lock(eventId: Long, format: String): ConnectionIO[Unit] =
    sql"""UPDATE events SET draw_locked_at = now(), format = $format, routing = 'real_wins'
          WHERE id = $eventId""".update.run.void

  def unlock(eventId: Long): ConnectionIO[Unit] =
    sql"UPDATE events SET draw_locked_at = NULL, format = NULL WHERE id = $eventId".update.run.void

  def setRoundRobinFormat(eventId: Long, f: ScoreFormat): ConnectionIO[Unit] =
    sql"""UPDATE events SET rr_games = ${f.games}, rr_points = ${f.points}, rr_extension = ${f.extension}
          WHERE id = $eventId""".update.run.void

  def setSeeds(eventId: Long, seeds: List[(Long, Int)], byes: Set[Long]): ConnectionIO[Unit] =
    sql"UPDATE entries SET seed = NULL, bye = false WHERE event_id = $eventId".update.run *>
      seeds.traverse_((id, seed) =>
        sql"UPDATE entries SET seed = $seed, bye = ${byes(id)} WHERE id = $id AND event_id = $eventId".update.run
      )

  def setWithdrawn(entryId: Long, withdrawn: Boolean): ConnectionIO[Unit] =
    sql"UPDATE entries SET withdrawn = $withdrawn WHERE id = $entryId".update.run.void

  def courtCount(tid: Long): ConnectionIO[Int] =
    sql"SELECT court_count FROM tournaments WHERE id = $tid".query[Int].unique

  def setCourtCount(tid: Long, n: Int): ConnectionIO[Unit] =
    sql"UPDATE tournaments SET court_count = $n WHERE id = $tid".update.run.void

  def log(tid: Long, what: String, why: String): ConnectionIO[Unit] =
    sql"INSERT INTO change_log (tournament_id, what, why) VALUES ($tid, $what, $why)".update.run.void

  def changes(tid: Long): ConnectionIO[List[(Instant, String, String)]] =
    sql"SELECT at, what, why FROM change_log WHERE tournament_id = $tid ORDER BY at DESC, id DESC LIMIT 200"
      .query[(Instant, String, String)]
      .to[List]

  /** Puts a place back to being filled automatically from its source ("Loser of R1-4"). */
  def restoreSide(id: Long, side: Side): ConnectionIO[Unit] =
    (side match
      case Side.A => sql"UPDATE matches SET side_a = NULL, manual_a = false, open_a = false WHERE id = $id"
      case Side.B => sql"UPDATE matches SET side_b = NULL, manual_b = false, open_b = false WHERE id = $id"
    ).update.run.void

  def setFlightFormat(eventId: Long, f: ScoreFormat): ConnectionIO[Unit] =
    sql"""UPDATE events SET fl_games = ${f.games}, fl_points = ${f.points}, fl_extension = ${f.extension}
          WHERE id = $eventId""".update.run.void

  /** Back to not played: clears the score, winner and walkover (the players stay). */
  def clearResult(id: Long): ConnectionIO[Unit] =
    sql"""UPDATE matches SET games = NULL, winner = NULL, walkover = false, finished_at = NULL, needs_replay = false
          WHERE id = $id""".update.run.void

  /** Remembers who was in a place before a replacement (only the first original is kept). */
  def setReplaced(id: Long, side: Side, original: Option[Long]): ConnectionIO[Unit] =
    (side match
      case Side.A => sql"UPDATE matches SET replaced_a = $original WHERE id = $id"
      case Side.B => sql"UPDATE matches SET replaced_b = $original WHERE id = $id"
    ).update.run.void

  // ---- courts, rest and the venue screen --------------------------------------------------------------

  /** Rest minutes (adults, juniors) and the screen's announcement seconds. */
  def deskSettings(tid: Long): ConnectionIO[(Int, Int, Int)] =
    sql"SELECT rest_adult_minutes, rest_junior_minutes, announce_seconds FROM tournaments WHERE id = $tid"
      .query[(Int, Int, Int)]
      .unique

  def setDeskSettings(tid: Long, adult: Int, junior: Int, announce: Int): ConnectionIO[Unit] =
    sql"""UPDATE tournaments SET rest_adult_minutes = $adult, rest_junior_minutes = $junior,
          announce_seconds = $announce WHERE id = $tid""".update.run.void

  def courtsOff(tid: Long): ConnectionIO[Set[Int]] =
    sql"SELECT court FROM courts_off WHERE tournament_id = $tid".query[Int].to[List].map(_.toSet)

  def setCourtOff(tid: Long, court: Int, off: Boolean): ConnectionIO[Unit] =
    (if off then
       sql"INSERT INTO courts_off (tournament_id, court) VALUES ($tid, $court) ON CONFLICT DO NOTHING"
     else sql"DELETE FROM courts_off WHERE tournament_id = $tid AND court = $court").update.run.void

  /** player id -> (ready at, set at). */
  def restOverrides(tid: Long): ConnectionIO[Map[Long, (Instant, Instant)]] =
    sql"SELECT player_id, ready_at, set_at FROM rest_overrides WHERE tournament_id = $tid"
      .query[(Long, Instant, Instant)]
      .to[List]
      .map(_.map((p, r, s) => p -> (r, s)).toMap)

  def setRestOverride(tid: Long, playerId: Long, readyAt: Instant): ConnectionIO[Unit] =
    sql"""INSERT INTO rest_overrides (tournament_id, player_id, ready_at, set_at) VALUES ($tid, $playerId, $readyAt, now())
          ON CONFLICT (tournament_id, player_id) DO UPDATE SET ready_at = EXCLUDED.ready_at, set_at = now()""".update.run.void

  /** Moves a called match to another court, keeping when it was called. */
  def moveCourt(id: Long, court: Int): ConnectionIO[Unit] =
    sql"UPDATE matches SET court = $court WHERE id = $id".update.run.void
