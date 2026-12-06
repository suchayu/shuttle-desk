package badminton.service

import badminton.db.*
import badminton.domain.{AgeGroup, Discipline}
import badminton.draw.*
import cats.effect.IO
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*

import java.time.{Instant, LocalDate, ZoneId}

final case class SeedEntry(id: Long, names: String, clubs: String, teamLevel: Int, seed: Int, bye: Boolean)
final case class PreviewPair(label: String, a: Option[String], b: Option[String], clash: Boolean)

final case class DrawSummary(
    eventId: Long,
    code: String,
    name: String,
    ageGroup: AgeGroup,
    discipline: Discipline,
    entries: Int,
    plannedFormat: String,
    locked: Boolean,
    played: Int,
    total: Int,
    /** Losers move by real wins (draws locked from now on); false = fixed routing (locked earlier). */
    realWins: Boolean = false,
    /** Admin only: players who drop to a lower flight but found no empty place there (place them by hand). */
    alerts: List[String] = Nil
)

final case class EventDrawView(
    eventId: Long,
    tournamentId: Long,
    code: String,
    name: String,
    plannedFormat: String,
    locked: Boolean,
    roundRobinFormat: FormatView,
    /** The format used if the event plays flights (8 or more entries). */
    flightFormat: FormatView,
    entries: List[SeedEntry],
    byesNeeded: Int,
    preview: List[PreviewPair],
    warnings: List[String],
    matches: List[MatchView],
    standings: List[StandingView],
    flights: List[FlightResult],
    hasResults: Boolean
)

/** A court on the desk; `off` = marked "Not in action" (no match can be called to it). */
final case class CourtView(court: Int, current: Option[MatchView], off: Boolean = false)

/** A player still resting after their last match, and when they may be called. */
final case class RestNote(playerId: Long, name: String, readyAt: Instant)

/** A match ready to play. `resting` players block calling it until they are ready (or the admin says so). */
final case class QueueItem(
    matchView: MatchView,
    busy: List[String],
    resting: List[RestNote] = Nil,
    /** Its event is played on a later day (`PlayDay`): not "up next" yet; the desk can still call it. */
    later: Boolean = false
)
final case class DeskView(
    courtCount: Int,
    courts: List[CourtView],
    queue: List[QueueItem],
    recent: List[MatchView],
    restAdultMinutes: Int = 10,
    restJuniorMinutes: Int = 20,
    announceSeconds: Int = 30
)
final case class ChangeView(at: Instant, what: String, why: String)

trait DrawService:
  def summaries(tid: Long): IO[Option[List[DrawSummary]]]
  def eventDraw(eventId: Long): IO[Option[EventDrawView]]
  def saveSeeding(eventId: Long, order: List[Long], byes: Set[Long]): IO[Either[String, EventDrawView]]
  def autoSeed(eventId: Long): IO[Either[String, EventDrawView]]

  /** Sets the scoring format for the way the event will be played (round robin or flights). */
  def setFormat(eventId: Long, f: ScoreFormat): IO[Either[String, EventDrawView]]
  def lock(eventId: Long): IO[Either[String, EventDrawView]]
  def unlock(eventId: Long): IO[Either[String, EventDrawView]]

  def desk(tid: Long): IO[Option[DeskView]]
  def setCourts(tid: Long, n: Int): IO[Either[String, DeskView]]
  def call(matchId: Long, court: Int): IO[Either[String, MatchView]]
  def uncall(matchId: Long): IO[Either[String, MatchView]]

  /** Moves a match that is on court to another free court that is in action. */
  def moveCourt(matchId: Long, court: Int): IO[Either[String, MatchView]]

  /** Marks a court "Not in action" (or back in action). A court with a match on it must be cleared first. */
  def setCourtOff(tid: Long, court: Int, off: Boolean): IO[Either[String, DeskView]]

  /** "Ready now" (rest skipped) or "ready in N minutes" from now (earlier or later) for one player. */
  def adjustRest(tid: Long, playerId: Long, readyNow: Boolean, minutes: Int): IO[Either[String, DeskView]]

  /** Rest minutes for adults and juniors, and the venue screen's announcement seconds. */
  def setDeskSettings(tid: Long, adult: Int, junior: Int, announce: Int): IO[Either[String, DeskView]]
  def result(matchId: Long, games: List[(Int, Int)]): IO[Either[String, MatchView]]
  def matches(tid: Long, ids: List[Long]): IO[List[MatchView]]
  def allMatches(tid: Long): IO[List[MatchView]]

  /** What a corrected result would change, without saving it. */
  def previewCorrection(matchId: Long, games: List[(Int, Int)]): IO[Either[String, List[String]]]
  def correct(matchId: Long, games: List[(Int, Int)], reason: String): IO[Either[String, MatchView]]
  def walkover(matchId: Long, winner: Side, reason: String): IO[Either[String, MatchView]]
  def swap(a: Long, sideA: Side, b: Long, sideB: Side, reason: String): IO[Either[String, Unit]]
  def replace(matchId: Long, side: Side, entryId: Long, reason: String): IO[Either[String, MatchView]]
  def withdraw(entryId: Long, reason: String): IO[Either[String, Unit]]

  /** Gives the known player in a match a bye: the place still waiting for a player ("Loser of R1-4") is left
    * empty, so the player it would have brought has no match here.
    */
  def giveBye(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]]

  /** Undoes a bye the admin gave: the place is filled from the draw again ("Loser of R1-4"). */
  def restoreSide(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]]

  /** What undoing a played result (or walkover) would change, without saving it. */
  def previewUndo(matchId: Long): IO[Either[String, List[String]]]

  /** Back to not played. Later matches that depended on it change; played ones are marked "needs replay". */
  def undoResult(matchId: Long, reason: String): IO[Either[String, MatchView]]

  /** Undoes a replacement from the wait list while the match is unplayed: the original player is back in the
    * place and the replacement goes back to the wait list.
    */
  def restoreOriginal(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]]

  /** Brings a withdrawn player back into a round robin: their results count again and unplayed matches return
    * to the desk queue. With `undoWalkovers`, walkovers recorded against them are undone too.
    */
  def restoreEntry(entryId: Long, reason: String, undoWalkovers: Boolean): IO[Either[String, Unit]]
  def changes(tid: Long): IO[Option[List[ChangeView]]]

object DrawService:
  private type CIO[A] = ConnectionIO[A]
  private def fail[A](msg: String): CIO[Either[String, A]] = Left(msg).pure[CIO]

  def plannedFormat(n: Int): String = if n >= FlightDraw.MinEntries then "Flights" else "RoundRobin"

  /** Everyone plays everyone once in a round robin, so players are never swapped or replaced in one match. */
  val RoundRobinNoSwap =
    "In a round robin every player plays everyone once, so players can't be swapped or replaced in one match. " +
      "Use a walkover for one match, or withdraw the player from the round robin."

  private def clubsOf(e: EntryRow): Set[String] = Set(e.club1) ++ e.club2

  def apply(xa: Transactor[IO]): DrawService = new DrawService:

    // ---- loading ----------------------------------------------------------------------------------------

    private def entryMap(tid: Long): CIO[Map[Long, EntryRow]] =
      ImportRepo.entries(tid).map(_.map(e => e.id -> e).toMap)

    /** Entries that will play: visible, not withdrawn, not on the wait list. */
    private def activeEntries(ev: EventRow, all: Map[Long, EntryRow]): List[EntryRow] =
      ImportService
        .withWaitList(ev.maxEntries, all.values.filter(_.eventId == ev.id).toList)
        .filter(v => !v.waitList && !v.row.hidden && !v.row.withdrawn)
        .map(_.row)

    /** The seeding order: the saved order (Seeding & byes) when there is one, else automatic by level.
      * Entries without a saved seed (new since the order was saved, e.g. after a re-import) go at the bottom
      * in level order, so a saved order is never thrown away.
      */
    private def seeded(active: List[EntryRow]): List[EntryRow] =
      def byLevel(es: List[EntryRow]) =
        Seeding
          .byLevel(es.map(e => Seeding.Seedable(e.id, e.teamLevel, e.regOrder, clubsOf(e))))
          .map(s => es.find(_.id == s.id).get)
      val (saved, fresh) = active.partition(_.seed.isDefined)
      if saved.isEmpty then byLevel(active)
      else saved.sortBy(e => (e.seed, e.regOrder)) ++ byLevel(fresh)

    private def view(eventId: Long): CIO[Option[EventDrawView]] =
      MatchRepo.event(eventId).flatMap {
        case None => None.pure[CIO]
        case Some(ev) =>
          for
            all <- entryMap(ev.tournamentId)
            rows <- MatchRepo.forEvent(eventId)
          yield
            val active = activeEntries(ev, all)
            val ordered = seeded(active)
            val planned = ev.format.getOrElse(plannedFormat(active.size))
            val byes = ordered.filter(_.bye).map(_.id).toSet
            val (preview, warnings, needed) =
              if ev.locked || planned != "Flights" then
                (
                  Nil,
                  if !ev.locked && active.size < 2 then List("At least 2 entries are needed to make a draw.")
                  else Nil,
                  0
                )
              else
                FlightDraw.build(ordered.map(_.id), byes) match
                  case Left(err) => (Nil, List(err), FlightDraw.byesNeeded(active.size))
                  case Right(specs) =>
                    val pairs = specs.filter(_.stage == "R1").map { s =>
                      val a = s.sideA.flatMap(all.get)
                      val b = s.sideB.flatMap(all.get)
                      val clash = (a, b) match
                        case (Some(x), Some(y)) => (clubsOf(x) intersect clubsOf(y)).nonEmpty
                        case _                  => false
                      PreviewPair(
                        s"Match ${s.position}",
                        // Either place can be the bye (Excel order puts some byes on the first line).
                        a.map(_.names).orElse(Some("Bye")),
                        b.map(_.names).orElse(Some("Bye")),
                        clash
                      )
                    }
                    val clashes = pairs
                      .filter(_.clash)
                      .map(p =>
                        s"${p.a.getOrElse("")} and ${p.b.getOrElse("")} are from the same club in round 1. Move one of them."
                      )
                    (pairs, clashes, FlightDraw.byesNeeded(active.size))
            val views = Views.matches(ev, rows, all)
            val drawEntries =
              if ev.locked then
                val ids = views.flatMap(_.entryIds).distinct
                ordered.filter(e => ids.contains(e.id)) ++ ids
                  .filterNot(ordered.map(_.id).contains)
                  .flatMap(all.get)
              else ordered
            Some(
              EventDrawView(
                ev.id,
                ev.tournamentId,
                ev.code,
                ev.name,
                planned,
                ev.locked,
                FormatView.of(ev.roundRobinFormat),
                FormatView.of(ev.flightFormat),
                drawEntries.zipWithIndex
                  .map((e, i) => SeedEntry(e.id, e.names, e.clubs, e.teamLevel, i + 1, e.bye)),
                needed,
                preview,
                warnings,
                views,
                if planned == "RoundRobin" then Views.standings(views, all) else Nil,
                if planned == "Flights" then Views.flightResults(views) else Nil,
                rows.exists(_.finished)
              )
            )
      }

    private def viewE(eventId: Long): CIO[Either[String, EventDrawView]] =
      view(eventId).map(_.toRight("Event not found"))

    /** Copies the progression result into the stored sides. A played match whose players changed is reset. */
    private def refresh(eventId: Long, tid: Long): CIO[Unit] =
      def loop(n: Int): CIO[Unit] =
        (MatchRepo.event(eventId), MatchRepo.forEvent(eventId)).tupled.flatMap { (ev, rows) =>
          val resolved = Progression.resolve(rows.map(_.state), ev.exists(_.realWins))
          val changed = rows.flatMap { r =>
            val res = resolved(r.code)
            val (a, b) = (Progression.entryOf(res.a), Progression.entryOf(res.b))
            Option.when((a, b) != (r.sideA, r.sideB))((r, a, b))
          }
          if changed.isEmpty || n > 20 then ().pure[CIO]
          else
            changed.traverse_ { (r, a, b) =>
              if r.finished then
                MatchRepo.markReplay(r.id, a, b) *>
                  MatchRepo.log(
                    tid,
                    s"${r.code} needs replay: its players changed after it was played",
                    "Automatic"
                  )
              else MatchRepo.setSides(r.id, a, b)
            } *> loop(n + 1)
        }
      loop(0)

    private def matchCtx(matchId: Long): CIO[Option[(MatchRow, EventRow)]] =
      MatchRepo.get(matchId).flatMap {
        case None    => None.pure[CIO]
        case Some(m) => MatchRepo.event(m.eventId).map(_.map(m -> _))
      }

    private def matchView(matchId: Long): CIO[Either[String, MatchView]] =
      matchCtx(matchId).flatMap {
        case None => fail("Match not found")
        case Some((m, ev)) =>
          for
            all <- entryMap(ev.tournamentId)
            rows <- MatchRepo.forEvent(ev.id)
          yield Views.matches(ev, rows, all).find(_.id == m.id).toRight("Match not found")
      }

    private def withMatch[A](matchId: Long)(f: (MatchRow, EventRow) => CIO[Either[String, A]]) =
      matchCtx(matchId).flatMap {
        case None          => fail[A]("Match not found")
        case Some((m, ev)) => f(m, ev)
      }

    private def currentView(m: MatchRow, ev: EventRow): CIO[MatchView] =
      for
        all <- entryMap(ev.tournamentId)
        rows <- MatchRepo.forEvent(ev.id)
      yield Views.matches(ev, rows, all).find(_.id == m.id).get

    // ---- draws ------------------------------------------------------------------------------------------

    def summaries(tid: Long): IO[Option[List[DrawSummary]]] =
      (for
        t <- TournamentRepo.find(tid)
        events <- TournamentRepo.events(tid)
        rows <- MatchRepo.events(tid)
        all <- entryMap(tid)
        ms <- MatchRepo.forTournament(tid)
      yield t.map { _ =>
        events.map { e =>
          val row = rows.find(_.id == e.id).get
          val n = activeEntries(row, all).size
          val evRows = ms.filter(_.eventId == e.id)
          val mine = Views
            .matches(row, evRows, all)
            .filter(v => v.status != "Bye" && v.status != "Void")
          val alerts =
            if !row.realWins then Nil
            else
              Progression.run(evRows.map(_.state), realWins = true).unplaced.map { u =>
                val who = all.get(u.entryId).map(_.names).getOrElse("A player")
                s"${who} lost ${u.from} and drops to Flight ${u.flight}, but no place is empty there. " +
                  "Put them in with Edit draw."
              }
          DrawSummary(
            e.id,
            e.code,
            e.name,
            e.ageGroup,
            e.discipline,
            n,
            row.format.getOrElse(plannedFormat(n)),
            row.locked,
            mine.count(_.status == "Done"),
            mine.size,
            row.realWins,
            alerts
          )
        }
      }).transact(xa)

    def eventDraw(eventId: Long): IO[Option[EventDrawView]] = view(eventId).transact(xa)

    def saveSeeding(eventId: Long, order: List[Long], byes: Set[Long]): IO[Either[String, EventDrawView]] =
      MatchRepo
        .event(eventId)
        .flatMap {
          case None                  => fail("Event not found")
          case Some(ev) if ev.locked => fail("The draw is locked. Use Edit draw to change matches.")
          case Some(ev) =>
            entryMap(ev.tournamentId).flatMap { all =>
              val active = activeEntries(ev, all).map(_.id).toSet
              if order.toSet != active || order.size != active.size then
                fail("The seeding list does not match the current entries. Reload the page.")
              else if !byes.subsetOf(active) then
                fail("A bye was given to an entry that is not in this event.")
              else
                MatchRepo.setSeeds(eventId, order.zipWithIndex.map((id, i) => id -> (i + 1)), byes) *> viewE(
                  eventId
                )
            }
        }
        .transact(xa)

    def autoSeed(eventId: Long): IO[Either[String, EventDrawView]] =
      MatchRepo
        .event(eventId)
        .flatMap {
          case None                  => fail("Event not found")
          case Some(ev) if ev.locked => fail("The draw is locked.")
          case Some(_)               => MatchRepo.setSeeds(eventId, Nil, Set.empty) *> viewE(eventId)
        }
        .transact(xa)

    def setFormat(eventId: Long, f: ScoreFormat): IO[Either[String, EventDrawView]] =
      MatchRepo
        .event(eventId)
        .flatMap {
          case None => fail("Event not found")
          case Some(ev) =>
            for
              rows <- MatchRepo.forEvent(eventId)
              all <- entryMap(ev.tournamentId)
              planned = ev.format.getOrElse(plannedFormat(activeEntries(ev, all).size))
              r <-
                if rows.exists(_.finished) then
                  fail("The format cannot change after the first result is saved.")
                else
                  (if planned == "RoundRobin" then MatchRepo.setRoundRobinFormat(eventId, f)
                   else MatchRepo.setFlightFormat(eventId, f)) *> viewE(eventId)
            yield r
        }
        .transact(xa)

    def lock(eventId: Long): IO[Either[String, EventDrawView]] =
      MatchRepo
        .event(eventId)
        .flatMap {
          case None                  => fail("Event not found")
          case Some(ev) if ev.locked => fail("The draw is already locked.")
          case Some(ev) =>
            entryMap(ev.tournamentId).flatMap { all =>
              val ordered = seeded(activeEntries(ev, all))
              val format = plannedFormat(ordered.size)
              val specs: Either[String, List[MatchSpec]] =
                if ordered.size < 2 then Left("At least 2 entries are needed to make a draw.")
                else if format == "Flights" then
                  FlightDraw.build(ordered.map(_.id), ordered.filter(_.bye).map(_.id).toSet)
                else Right(RoundRobin.build(ordered.map(_.id)))
              specs match
                case Left(err) => fail(err)
                case Right(ms) =>
                  MatchRepo.setSeeds(
                    eventId,
                    ordered.zipWithIndex.map((e, i) => e.id -> (i + 1)),
                    ordered.filter(_.bye).map(_.id).toSet
                  ) *>
                    MatchRepo.insert(eventId, ms) *>
                    MatchRepo.lock(eventId, format) *>
                    refresh(eventId, ev.tournamentId) *>
                    MatchRepo.log(
                      ev.tournamentId,
                      s"${ev.name}: draw locked (${ordered.size} entries, " +
                        s"${if format == "Flights" then "A/B/C/D flights" else "round robin"})",
                      "Draw locked"
                    ) *>
                    viewE(eventId)
            }
        }
        .transact(xa)

    def unlock(eventId: Long): IO[Either[String, EventDrawView]] =
      MatchRepo
        .event(eventId)
        .flatMap {
          case None                   => fail("Event not found")
          case Some(ev) if !ev.locked => fail("The draw is not locked.")
          case Some(ev) =>
            MatchRepo.forEvent(eventId).flatMap { rows =>
              if rows.exists(_.finished) then
                fail("Results have been entered, so the draw cannot be unlocked. Use Edit draw instead.")
              else
                MatchRepo.deleteForEvent(eventId) *> MatchRepo.unlock(eventId) *>
                  MatchRepo.log(ev.tournamentId, s"${ev.name}: draw unlocked", "Draw unlocked") *> viewE(
                    eventId
                  )
            }
        }
        .transact(xa)

    // ---- results desk -----------------------------------------------------------------------------------

    def allMatches(tid: Long): IO[List[MatchView]] =
      (for
        events <- MatchRepo.events(tid)
        all <- entryMap(tid)
        rows <- MatchRepo.forTournament(tid)
      yield events.filter(_.locked).flatMap(ev => Views.matches(ev, rows.filter(_.eventId == ev.id), all)))
        .transact(xa)

    def matches(tid: Long, ids: List[Long]): IO[List[MatchView]] =
      allMatches(tid).map(ms => ids.flatMap(id => ms.find(_.id == id)))

    def desk(tid: Long): IO[Option[DeskView]] =
      (for
        t <- TournamentRepo.find(tid)
        n <- if t.isDefined then MatchRepo.courtCount(tid) else 0.pure[CIO]
        all <- entryMap(tid)
        settings <- if t.isDefined then MatchRepo.deskSettings(tid) else (10, 20, 30).pure[CIO]
        off <- MatchRepo.courtsOff(tid)
        overrides <- MatchRepo.restOverrides(tid)
        events <- TournamentRepo.events(tid)
      yield t.map(tour => (tour, n, all, settings, off, overrides, events))).transact(xa).flatMap {
        case None => IO.pure(None)
        case Some((tour, n, all, (restAdult, restJunior, announce), off, overrides, events)) =>
          (allMatches(tid), IO.realTimeInstant).tupled.map { (ms, now) =>
            val today = LocalDate.ofInstant(now, ZoneId.systemDefault())
            def later(v: MatchView) = PlayDay.isLater(v.eventDay, tour.startDate, tour.endDate, today)
            val onCourt = ms.filter(_.status == "OnCourt")
            def players(v: MatchView) = v.entryIds.flatMap(id => all.get(id).toList.flatMap(_.playerIds))
            val busyPlayers = onCourt.flatMap(v => players(v).map(_ -> v)).toMap
            // When each player last finished a match they actually played (walkovers and byes don't tire anyone).
            val lastFinish: Map[Long, Instant] = ms
              .filter(v => v.status == "Done" && !v.walkover && v.a.isDefined && v.b.isDefined)
              .flatMap(v => v.finishedAt.toList.flatMap(at => players(v).map(_ -> at)))
              .groupMapReduce(_._1)(_._2)((x, y) => if x.isAfter(y) then x else y)
            val names: Map[Long, String] = all.values
              .flatMap(e => List(e.player1Id -> e.player1) ++ e.player2Id.zip(e.player2))
              .toMap
            val junior = events.filter(e => Rest.isJunior(e.underAge)).map(_.id).toSet
            def resting(v: MatchView): List[RestNote] =
              val minutes = if junior(v.eventId) then restJunior else restAdult
              players(v).toList.sorted.flatMap { p =>
                Rest
                  .readyAt(lastFinish.get(p), minutes, overrides.get(p))
                  .filter(_.isAfter(now))
                  .map(at => RestNote(p, names.getOrElse(p, "A player"), at))
              }
            val queue = ms
              .filter(_.status == "Ready")
              .map { v =>
                val busy = players(v).toList
                  .flatMap(busyPlayers.get)
                  .distinct
                  .map(c => s"A player is on court ${c.court.getOrElse(0)} (${c.eventName})")
                QueueItem(v, busy, resting(v), later(v))
              }
              // Today's matches (and earlier days' leftovers) first: ready to call (in draw order), then resting
              // ones by when they are ready. Later days' matches after them, by day.
              .sortBy(q =>
                (
                  q.later,
                  q.matchView.eventDay.map(_.toEpochDay).getOrElse(0L),
                  q.resting.nonEmpty,
                  q.resting.map(_.readyAt.toEpochMilli).maxOption.getOrElse(0L),
                  q.matchView.round,
                  q.matchView.eventId,
                  q.matchView.position
                )
              )
            val courts = (1 to n).toList.map(c => CourtView(c, onCourt.find(_.court.contains(c)), off(c)))
            val recent = ms.filter(_.finishedAt.isDefined).sortBy(_.finishedAt.get).reverse.take(12)
            Some(DeskView(n, courts, queue, recent, restAdult, restJunior, announce))
          }
      }

    def setCourts(tid: Long, n: Int): IO[Either[String, DeskView]] =
      if n < 1 || n > 40 then IO.pure(Left("Courts must be between 1 and 40."))
      else MatchRepo.setCourtCount(tid, n).transact(xa) *> desk(tid).map(_.toRight("Tournament not found"))

    /** Why a match can't go on `court` now, if anything (court free, in action, players not resting). */
    private def courtProblem(tid: Long, matchId: Long, court: Int): IO[Option[String]] =
      desk(tid).map {
        case None => Some("Tournament not found")
        case Some(d) =>
          d.courts.find(_.court == court) match
            case None             => Some(s"There is no court $court.")
            case Some(c) if c.off => Some(s"Court $court is not in action.")
            case Some(c) if c.current.exists(_.id != matchId) =>
              Some(s"Court $court is still in use. Save that result first.")
            case _ =>
              d.queue.find(_.matchView.id == matchId).flatMap { q =>
                Option.when(q.resting.nonEmpty) {
                  val fmt =
                    java.time.format.DateTimeFormatter.ofPattern("h:mm a").withZone(ZoneId.systemDefault())
                  val who = q.resting.map(r => s"${r.name} (until ${fmt.format(r.readyAt)})").mkString(", ")
                  s"Still resting: $who. Press “Ready now” if they agree to play early."
                }
              }
      }

    def call(matchId: Long, court: Int): IO[Either[String, MatchView]] =
      MatchRepo.get(matchId).flatMap(_.traverse(m => MatchRepo.event(m.eventId))).transact(xa).flatMap {
        case Some(Some(ev)) =>
          courtProblem(ev.tournamentId, matchId, court).flatMap {
            case Some(problem) => IO.pure(Left(problem))
            case None =>
              withMatch(matchId) { (m, ev) =>
                currentView(m, ev).flatMap { v =>
                  if v.status != "Ready" then fail("This match is not ready to be called.")
                  else MatchRepo.call(m.id, Some(court)) *> matchView(m.id)
                }
              }.transact(xa)
          }
        case _ => IO.pure(Left("Match not found"))
      }

    def moveCourt(matchId: Long, court: Int): IO[Either[String, MatchView]] =
      MatchRepo
        .get(matchId)
        .flatMap(_.traverse(m => MatchRepo.event(m.eventId).map(m -> _)))
        .transact(xa)
        .flatMap {
          case Some((m, Some(ev))) if m.court.isEmpty || m.finished =>
            IO.pure(Left("Only a match that is on court can be moved."))
          case Some((m, Some(ev))) if m.court.contains(court) =>
            IO.pure(Left(s"The match is already on court $court."))
          case Some((m, Some(ev))) =>
            courtProblem(ev.tournamentId, matchId, court).flatMap {
              case Some(problem) if !problem.startsWith("Still resting") => IO.pure(Left(problem))
              case _ =>
                (MatchRepo.moveCourt(m.id, court) *>
                  MatchRepo.log(
                    ev.tournamentId,
                    s"${ev.name} ${m.code}: moved from court ${m.court.getOrElse(0)} to court $court",
                    "Court change"
                  ) *>
                  matchView(m.id)).transact(xa)
            }
          case _ => IO.pure(Left("Match not found"))
        }

    def setCourtOff(tid: Long, court: Int, off: Boolean): IO[Either[String, DeskView]] =
      desk(tid).flatMap {
        case None                                          => IO.pure(Left("Tournament not found"))
        case Some(d) if !d.courts.exists(_.court == court) => IO.pure(Left(s"There is no court $court."))
        case Some(d) if off && d.courts.exists(c => c.court == court && c.current.isDefined) =>
          IO.pure(Left(s"Court $court has a match on it. Move the match to another court first."))
        case Some(_) =>
          (MatchRepo.setCourtOff(tid, court, off) *>
            MatchRepo.log(
              tid,
              s"Court $court ${if off then "not in action" else "back in action"}",
              "Court status"
            ))
            .transact(xa) *> desk(tid).map(_.toRight("Tournament not found"))
      }

    def adjustRest(tid: Long, playerId: Long, readyNow: Boolean, minutes: Int): IO[Either[String, DeskView]] =
      if !readyNow && (minutes < 1 || minutes > 120) then IO.pure(Left("Minutes must be between 1 and 120."))
      else
        (desk(tid), IO.realTimeInstant).tupled.flatMap {
          case (None, _) => IO.pure(Left("Tournament not found"))
          case (Some(d), now) =>
            val note = d.queue.flatMap(_.resting).find(_.playerId == playerId)
            val name = note.map(_.name).getOrElse("Player")
            // "Ready in N min" counts from now, so it can shorten a rest as well as lengthen it.
            val readyAt = if readyNow then now else now.plusSeconds(minutes * 60L)
            val fmt = java.time.format.DateTimeFormatter.ofPattern("h:mm a").withZone(ZoneId.systemDefault())
            val what =
              if readyNow then s"$name: ready now (rest skipped)"
              else s"$name: ready in $minutes min (at ${fmt.format(readyAt)})"
            (MatchRepo.setRestOverride(tid, playerId, readyAt) *> MatchRepo.log(tid, what, "Rest time"))
              .transact(xa) *> desk(tid).map(_.toRight("Tournament not found"))
        }

    def setDeskSettings(tid: Long, adult: Int, junior: Int, announce: Int): IO[Either[String, DeskView]] =
      if adult < 0 || adult > 120 || junior < 0 || junior > 120 then
        IO.pure(Left("Rest time must be between 0 and 120 minutes."))
      else if announce < 5 || announce > 300 then
        IO.pure(Left("The screen shows a new call for 5 to 300 seconds."))
      else
        MatchRepo.setDeskSettings(tid, adult, junior, announce).transact(xa) *>
          desk(tid).map(_.toRight("Tournament not found"))

    /** Recall: takes an unplayed match off its court; the court is free and the match is back in the queue.
      */
    def uncall(matchId: Long): IO[Either[String, MatchView]] =
      withMatch(matchId) { (m, ev) =>
        m.court match
          case _ if m.finished => fail("This match has been played, so it can't be recalled.")
          case None            => fail("This match is not on a court.")
          case Some(court) =>
            MatchRepo.call(m.id, None) *>
              MatchRepo.log(
                ev.tournamentId,
                s"${ev.name} ${m.code}: recalled from court $court to the queue",
                "Recalled"
              ) *>
              matchView(m.id)
      }.transact(xa)

    private def saveResult(
        m: MatchRow,
        ev: EventRow,
        games: List[(Int, Int)]
    ): CIO[Either[String, MatchView]] =
      currentView(m, ev).flatMap { v =>
        if v.a.isEmpty || v.b.isEmpty then fail("Both players must be known before a result can be saved.")
        else
          Scoring.winner(ev.scoreFormat, games) match
            case Left(err) => fail(err)
            case Right(w)  =>
              // Freeze the sides so they cannot shift under a saved result.
              MatchRepo.setSides(m.id, v.a.map(_.entryId), v.b.map(_.entryId)) *>
                MatchRepo.setResult(m.id, games, w, walkover = false) *>
                refresh(ev.id, ev.tournamentId) *> matchView(m.id)
      }

    def result(matchId: Long, games: List[(Int, Int)]): IO[Either[String, MatchView]] =
      withMatch(matchId) { (m, ev) =>
        if m.finished then fail("A result is already saved. Use Edit draw to correct it.")
        else saveResult(m, ev, games)
      }.transact(xa)

    // ---- edits at any time ------------------------------------------------------------------------------

    private def describe(v: MatchView, all: Map[Long, EntryRow], resolved: Resolved): String =
      def name(s: Slot) = s match
        case Slot.Open => "an empty place"
        case _         => Progression.entryOf(s).flatMap(all.get).map(_.names).getOrElse("nobody yet")
      s"${v.label} (${v.code}): ${name(resolved.a)} vs ${name(resolved.b)}"

    def previewCorrection(matchId: Long, games: List[(Int, Int)]): IO[Either[String, List[String]]] =
      withMatch(matchId) { (m, ev) =>
        Scoring.winner(ev.scoreFormat, games) match
          case Left(err) => fail(err)
          case Right(w) =>
            for
              all <- entryMap(ev.tournamentId)
              rows <- MatchRepo.forEvent(ev.id)
            yield
              val before = Progression.resolve(rows.map(_.state), ev.realWins)
              val after = Progression.resolve(
                rows.map(r => if r.id == m.id then r.state.copy(winner = Some(w)) else r.state),
                ev.realWins
              )
              val views = Views.matches(ev, rows, all)
              if m.winnerSide.contains(w) || m.winnerSide.isEmpty then
                Right(List("Same winner — only the score changes. Nobody moves."))
              else
                val changes = rows.filter(r => r.id != m.id).flatMap { r =>
                  val (b, a) = (before(r.code), after(r.code))
                  Option.when((b.a, b.b) != (a.a, a.b)) {
                    val v = views.find(_.id == r.id).get
                    val replay = if r.finished then " — already played, will be marked “needs replay”" else ""
                    s"${describe(v, all, a)}$replay"
                  }
                }
                Right(
                  s"The winner changes. These matches change:" :: (if changes.isEmpty then
                                                                     List("No later match is affected yet.")
                                                                   else changes)
                )
      }.transact(xa)

    def correct(matchId: Long, games: List[(Int, Int)], reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          currentView(m, ev).flatMap { v =>
            val before = v.games.map((a, b) => s"$a–$b").mkString(", ")
            saveResult(m.copy(winner = None), ev, games).flatTap {
              case Right(nv) =>
                MatchRepo.log(
                  ev.tournamentId,
                  s"${ev.name} ${v.code}: result corrected from ${
                      if before.isEmpty then "none" else before
                    } to " +
                    s"${games.map((a, b) => s"$a–$b").mkString(", ")}" +
                    (if nv.winner != v.winner then
                       s" — winner now ${nv.winnerSide.map(_.names).getOrElse("")}"
                     else ""),
                  reason.trim
                )
              case Left(_) => ().pure[CIO]
            }
          }
        }.transact(xa)

    def walkover(matchId: Long, winner: Side, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the walkover."))
      else
        withMatch(matchId) { (m, ev) =>
          currentView(m, ev).flatMap { v =>
            (v.a, v.b) match
              case (Some(a), Some(b)) =>
                val (w, l) = if winner == Side.A then (a, b) else (b, a)
                MatchRepo.setSides(m.id, Some(a.entryId), Some(b.entryId)) *>
                  MatchRepo.setResult(m.id, Nil, winner, walkover = true) *>
                  refresh(ev.id, ev.tournamentId) *>
                  MatchRepo.log(
                    ev.tournamentId,
                    s"${ev.name} ${v.code}: ${l.names} withdrew — walkover to ${w.names}",
                    reason.trim
                  ) *>
                  matchView(m.id)
              case _ => fail("Both players must be known before a walkover can be given.")
          }
        }.transact(xa)

    /** Moves a player into an empty (bye) place. The place they leave becomes a bye for their old opponent,
      * or (real-wins routing) an empty place for the admin to fill: no automatic byes.
      */
    private def moveIntoBye(
        ev: EventRow,
        player: SideView,
        from: MatchView,
        fromId: Long,
        fromSide: Side,
        to: MatchView,
        toId: Long,
        toSide: Side,
        reason: String
    ): CIO[Either[String, Unit]] =
      val toNote = if toSide == Side.A then to.aNote else to.bNote
      val toFrom = if toSide == Side.A then to.aFrom else to.bFrom
      val place =
        if toNote == "Bye" then s"the bye in ${to.code}"
        else if toNote == Views.EmptyPlace then s"the empty place in ${to.code}"
        else s"${to.code} (in place of the ${toFrom.head.toLower}${toFrom.tail})"
      val flights =
        if to.stage != from.stage && to.stage != "R1" then s" (Flight ${from.stage} → Flight ${to.stage})"
        else ""
      MatchRepo.setManualSide(toId, toSide, Some(player.entryId)) *>
        (if ev.realWins then MatchRepo.setOpenSide(fromId, fromSide)
         else MatchRepo.setManualSide(fromId, fromSide, None)) *>
        refresh(ev.id, ev.tournamentId) *>
        MatchRepo.log(
          ev.tournamentId,
          s"${ev.name}: ${player.names} moved from ${from.code} into $place$flights" +
            (if ev.realWins then s" — their place in ${from.code} is now empty"
             else if from.a.isDefined && from.b.isDefined then " — their opponent now has a bye"
             else ""),
          reason.trim
        ) *>
        Right(()).pure[CIO]

    def swap(a: Long, sideA: Side, b: Long, sideB: Side, reason: String): IO[Either[String, Unit]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        (matchCtx(a), matchCtx(b)).tupled
          .flatMap {
            case (Some((ma, ev)), Some((mb, evb))) if ev.id == evb.id =>
              if ma.stage == "RR" || mb.stage == "RR" then fail(RoundRobinNoSwap)
              else if ma.finished || mb.finished then
                fail("Only matches that have not been played can be swapped.")
              else
                for
                  va <- currentView(ma, ev)
                  vb <- currentView(mb, ev)
                  ea = if sideA == Side.A then va.a else va.b
                  eb = if sideB == Side.A then vb.a else vb.b
                  byeA = (if sideA == Side.A then va.aNote else va.bNote) == "Bye"
                  byeB = (if sideB == Side.A then vb.aNote else vb.bNote) == "Bye"
                  // A place still waiting for a player ("Loser of R1-4") can also take a player moved here.
                  openA = byeA || (if sideA == Side.A then va.aFrom else va.bFrom).nonEmpty
                  openB = byeB || (if sideB == Side.A then vb.aFrom else vb.bFrom).nonEmpty
                  r <- (ea, eb) match
                    case (Some(x), Some(y)) if !(a == b && sideA == sideB) =>
                      MatchRepo.setManualSide(ma.id, sideA, Some(y.entryId)) *>
                        MatchRepo.setManualSide(mb.id, sideB, Some(x.entryId)) *>
                        refresh(ev.id, ev.tournamentId) *>
                        MatchRepo.log(
                          ev.tournamentId,
                          s"${ev.name}: ${x.names} (${va.code}) and ${y.names} (${vb.code}) swapped places",
                          reason.trim
                        ) *>
                        Right(()).pure[CIO]
                    case (None, Some(y)) if openA && a != b =>
                      moveIntoBye(ev, y, vb, mb.id, sideB, va, ma.id, sideA, reason)
                    case (Some(x), None) if openB && a != b =>
                      moveIntoBye(ev, x, va, ma.id, sideA, vb, mb.id, sideB, reason)
                    case _ =>
                      fail[Unit](
                        "Pick a player from another unplayed match (or a bye place to move them into)."
                      )
                yield r
            case (Some(_), Some(_)) => fail("Both matches must be in the same event.")
            case _                  => fail("Match not found")
          }
          .transact(xa)

    def replace(matchId: Long, side: Side, entryId: Long, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          if m.stage == "RR" then fail(RoundRobinNoSwap)
          else if m.finished then fail("This match has been played. Correct the result instead.")
          else
            for
              all <- entryMap(ev.tournamentId)
              v <- currentView(m, ev)
              out = if side == Side.A then v.a else v.b
              rows <- MatchRepo.forEvent(ev.id)
              inDraw = Views.matches(ev, rows, all).flatMap(_.entryIds).toSet
              r <- all.get(entryId) match
                case Some(e) if e.eventId == ev.id && !inDraw(e.id) && !e.hidden =>
                  MatchRepo.setManualSide(m.id, side, Some(e.id)) *>
                    // Keep the first original, so "Put the original player back" restores them.
                    MatchRepo
                      .setReplaced(
                        m.id,
                        side,
                        (if side == Side.A then m.replacedA else m.replacedB).orElse(out.map(_.entryId))
                      ) *>
                    out.traverse_(o => MatchRepo.setWithdrawn(o.entryId, true)) *>
                    MatchRepo.setWithdrawn(e.id, false) *>
                    refresh(ev.id, ev.tournamentId) *>
                    MatchRepo.log(
                      ev.tournamentId,
                      s"${ev.name} ${v.code}: ${e.names} replaced ${out.map(_.names).getOrElse("an empty place")}",
                      reason.trim
                    ) *>
                    matchView(m.id)
                case _ => fail("Choose an entry from this event's wait list (or one not yet in the draw).")
            yield r
        }.transact(xa)

    def withdraw(entryId: Long, reason: String): IO[Either[String, Unit]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the withdrawal."))
      else
        sql"SELECT event_id FROM entries WHERE id = $entryId"
          .query[Long]
          .option
          .flatMap {
            case None => fail("Entry not found")
            case Some(eventId) =>
              for
                ev <- MatchRepo.event(eventId).map(_.get)
                all <- entryMap(ev.tournamentId)
                _ <- MatchRepo.setWithdrawn(entryId, true)
                _ <- MatchRepo.log(
                  ev.tournamentId,
                  s"${ev.name}: ${all.get(entryId).map(_.names).getOrElse("entry")} withdrew" +
                    (if ev.format.contains("RoundRobin") then " — their round-robin matches no longer count"
                     else ""),
                  reason.trim
                )
              yield Right(())
          }
          .transact(xa)

    def giveBye(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          if m.finished then fail("This match has been played. Correct the result instead.")
          else
            currentView(m, ev).flatMap { v =>
              val (place, other, from) =
                if side == Side.A then (v.a, v.b, v.aFrom) else (v.b, v.a, v.bFrom)
              (place, other) match
                case (None, Some(o)) if from.nonEmpty =>
                  MatchRepo.setManualSide(m.id, side, None) *>
                    refresh(ev.id, ev.tournamentId) *>
                    MatchRepo.log(
                      ev.tournamentId,
                      s"${ev.name} ${v.code}: ${o.names} given a bye — the ${from.head.toLower}${from.tail} " +
                        "will have no match here",
                      reason.trim
                    ) *>
                    matchView(m.id)
                case (Some(_), _) =>
                  fail("That place already has a player. Use withdrawal / walkover or swap instead.")
                case _ => fail("A bye can only be given when the other player in the match is known.")
            }
        }.transact(xa)

    def restoreSide(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          if m.finished then fail("This match has been played. Correct the result instead.")
          else
            currentView(m, ev).flatMap { v =>
              val (byeSet, from) = if side == Side.A then (v.aByeSet, v.aFrom) else (v.bByeSet, v.bFrom)
              // An empty place the admin left (a player moved away) can also go back to being filled automatically.
              val openSet = if side == Side.A then m.manualA && m.openA else m.manualB && m.openB
              if !byeSet && !(openSet && from.nonEmpty) then fail("There is no bye to undo in that place.")
              else
                MatchRepo.restoreSide(m.id, side) *>
                  refresh(ev.id, ev.tournamentId) *>
                  MatchRepo.log(
                    ev.tournamentId,
                    s"${ev.name} ${v.code}: ${
                        if byeSet then "bye" else "empty place"
                      } undone — back to $from",
                    reason.trim
                  ) *>
                  matchView(m.id)
            }
        }.transact(xa)

    /** Later matches whose players would change if match `m` had `winner` (None = not played). */
    private def knockOn(ev: EventRow, m: MatchRow, winner: Option[Side]): CIO[List[String]] =
      for
        all <- entryMap(ev.tournamentId)
        rows <- MatchRepo.forEvent(ev.id)
      yield
        val before = Progression.resolve(rows.map(_.state), ev.realWins)
        val after =
          Progression.resolve(
            rows.map(r => if r.id == m.id then r.state.copy(winner = winner) else r.state),
            ev.realWins
          )
        val views = Views.matches(ev, rows, all)
        rows.filter(_.id != m.id).flatMap { r =>
          val (b, a) = (before(r.code), after(r.code))
          Option.when((b.a, b.b) != (a.a, a.b)) {
            val replay = if r.finished then " — already played, will be marked “needs replay”" else ""
            s"${describe(views.find(_.id == r.id).get, all, a)}$replay"
          }
        }

    def previewUndo(matchId: Long): IO[Either[String, List[String]]] =
      withMatch(matchId) { (m, ev) =>
        if !m.finished then fail("This match has no result to undo.")
        else
          knockOn(ev, m, None).map { lines =>
            Right(
              (if lines.isEmpty then
                 List("Undoing it changes no later match: only this match goes back to not played.")
               else "Undoing it changes these matches:" :: lines)
            )
          }
      }.transact(xa)

    def undoResult(matchId: Long, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          if !m.finished then fail("This match has no result to undo.")
          else
            currentView(m, ev).flatMap { v =>
              val was = if m.walkover then "a walkover" else scoreTextOf(m.games)
              MatchRepo.clearResult(m.id) *>
                refresh(ev.id, ev.tournamentId) *>
                MatchRepo.log(
                  ev.tournamentId,
                  s"${ev.name} ${v.code}: result undone (was $was) — back to not played",
                  reason.trim
                ) *>
                matchView(m.id)
            }
        }.transact(xa)

    private def scoreTextOf(games: List[(Int, Int)]): String = games.map((a, b) => s"$a–$b").mkString(", ")

    def restoreOriginal(matchId: Long, side: Side, reason: String): IO[Either[String, MatchView]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for the change."))
      else
        withMatch(matchId) { (m, ev) =>
          val original = if side == Side.A then m.replacedA else m.replacedB
          if m.finished then fail("This match has been played. Undo the result first.")
          else
            original match
              case None => fail("Nobody was replaced in that place.")
              case Some(orig) =>
                for
                  all <- entryMap(ev.tournamentId)
                  v <- currentView(m, ev)
                  current = if side == Side.A then v.a else v.b
                  _ <- MatchRepo.setManualSide(m.id, side, Some(orig))
                  _ <- MatchRepo.setReplaced(m.id, side, None)
                  _ <- MatchRepo.setWithdrawn(orig, false)
                  _ <- refresh(ev.id, ev.tournamentId)
                  _ <- MatchRepo.log(
                    ev.tournamentId,
                    s"${ev.name} ${v.code}: ${all.get(orig).map(_.names).getOrElse("original player")} put back" +
                      current.fold("")(c => s" in place of ${c.names} (back on the wait list)"),
                    reason.trim
                  )
                  r <- matchView(m.id)
                yield r
        }.transact(xa)

    def restoreEntry(entryId: Long, reason: String, undoWalkovers: Boolean): IO[Either[String, Unit]] =
      if reason.trim.isEmpty then IO.pure(Left("Give a reason for bringing them back."))
      else
        sql"SELECT event_id FROM entries WHERE id = $entryId"
          .query[Long]
          .option
          .flatMap {
            case None => fail("Entry not found")
            case Some(eventId) =>
              MatchRepo.event(eventId).flatMap {
                case None => fail("Event not found")
                case Some(ev) if !ev.format.contains("RoundRobin") =>
                  fail(
                    "Bring back is for round robins. In flights, undo the walkover or put the original player back."
                  )
                case Some(ev) =>
                  for
                    all <- entryMap(ev.tournamentId)
                    r <- all.get(entryId) match
                      case Some(e) if !e.withdrawn => fail(s"${e.names} has not withdrawn.")
                      case _ =>
                        for
                          rows <- MatchRepo.forEvent(ev.id)
                          // Walkovers they lost (the opponent won without playing).
                          lost = rows.filter(r =>
                            r.walkover && ((r.sideA.contains(entryId) && r.winner.contains("B")) ||
                              (r.sideB.contains(entryId) && r.winner.contains("A")))
                          )
                          _ <- MatchRepo.setWithdrawn(entryId, false)
                          _ <-
                            if undoWalkovers then lost.traverse_(r => MatchRepo.clearResult(r.id))
                            else ().pure[CIO]
                          _ <- MatchRepo.log(
                            ev.tournamentId,
                            s"${ev.name}: ${all.get(entryId).map(_.names).getOrElse("entry")} brought back into the round robin" +
                              (if undoWalkovers && lost.nonEmpty then
                                 s" — ${lost.size} walkover(s) against them undone"
                               else ""),
                            reason.trim
                          )
                        yield Right(())
                  yield r
              }
          }
          .transact(xa)

    def changes(tid: Long): IO[Option[List[ChangeView]]] =
      (for
        t <- TournamentRepo.find(tid)
        cs <- MatchRepo.changes(tid)
      yield t.map(_ => cs.map(ChangeView.apply))).transact(xa)
