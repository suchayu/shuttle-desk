package badminton.service

import badminton.db.{EventFields, ImportRepo, MatchRepo, TournamentRepo}
import badminton.domain.*
import cats.effect.IO
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*

import java.time.LocalDate

/** One event on the admin's Events page. */
final case class EventView(event: Event, entries: Int, drawLocked: Boolean)

final case class EventsPage(
    tournament: Tournament,
    /** False from the start date: the event list is locked. */
    editable: Boolean,
    events: List[EventView],
    /** Standard events not offered, which can be added back. */
    available: List[EventDef]
)

/** A custom event the admin adds (U11, Masters 60+, ...). */
final case class CustomEvent(
    name: String,
    discipline: Discipline,
    gender: Option[Gender],
    minAge: Option[Int],
    underAge: Option[Int],
    maxEntries: Int,
    playDate: Option[LocalDate]
)

/** Changes to an event. Name and age rule can only change for custom events. */
final case class EventChange(
    maxEntries: Int,
    playDate: Option[LocalDate],
    name: Option[String] = None,
    minAge: Option[Int] = None,
    underAge: Option[Int] = None
)

/** One player on a day's check-in list, with the events they play that day. */
final case class CheckInPlayer(name: String, club: String, events: List[String])
final case class CheckInList(day: LocalDate, days: List[LocalDate], players: List[CheckInPlayer])

/** The admin picks and edits the tournament's events until its start date (CLAUDE.md). */
trait EventService:
  def page(tid: Long): IO[Option[EventsPage]]

  /** Players playing on a day (events without a day count as the first day), alphabetical by last name. */
  def checkIn(tid: Long, day: Option[LocalDate]): IO[Option[CheckInList]]
  def addStandard(tid: Long, code: String): IO[Either[String, EventsPage]]
  def addCustom(tid: Long, input: CustomEvent): IO[Either[String, EventsPage]]
  def update(eventId: Long, change: EventChange): IO[Either[String, EventsPage]]

  /** Removing an event with entries needs `confirm = true`; its entries are deleted with it. */
  def remove(eventId: Long, confirm: Boolean): IO[Either[String, EventsPage]]

object EventService:
  private type CIO[A] = ConnectionIO[A]
  private def fail[A](msg: String): CIO[Either[String, A]] = Left(msg).pure[CIO]

  val MinLimit = 2
  val MaxLimit = 256

  /** Checks a custom event's settings. Pure. */
  def validateCustom(c: CustomEvent, t: Tournament, others: List[Event]): Either[String, CustomEvent] =
    val name = c.name.trim
    if name.isEmpty then Left("Give the event a name.")
    else if name.length > 80 then Left("The event name must be 80 characters or fewer.")
    else if others.exists(_.name.equalsIgnoreCase(name)) || EventCatalog.all.exists(
        _.name.equalsIgnoreCase(name)
      )
    then Left(s"There is already an event called \"$name\".")
    else if c.discipline == Discipline.Mixed && c.gender.isDefined then Left("Mixed doubles has no gender.")
    // Singles or doubles with no gender is open to both (e.g. U13 Singles for boys and girls together).
    else validateCommon(c.maxEntries, c.playDate, c.minAge, c.underAge, t).map(_ => c.copy(name = name))

  private def validateCommon(
      limit: Int,
      day: Option[LocalDate],
      minAge: Option[Int],
      underAge: Option[Int],
      t: Tournament
  ): Either[String, Unit] =
    if limit < MinLimit || limit > MaxLimit then
      Left(s"The entry limit must be between $MinLimit and $MaxLimit.")
    else if day.exists(d => !t.includes(d)) then
      Left(s"The day must be between ${t.startDate} and ${t.endDate}.")
    else if minAge.exists(a => a < 1 || a > 99) then Left("The minimum age must be between 1 and 99.")
    else if underAge.exists(a => a < 2 || a > 100) then Left("The \"under\" age must be between 2 and 100.")
    else if minAge.exists(min => underAge.exists(min >= _)) then
      Left("The minimum age must be lower than the \"under\" age.")
    else Right(())

  /** "C1", "C2", ... — the first code not used in the tournament. */
  def nextCustomCode(existing: Set[String]): String =
    Iterator.from(1).map(i => s"C$i").find(c => !existing.contains(c)).get

  /** @param today the laptop's date; events lock from the tournament's start date */
  def apply(
      xa: Transactor[IO],
      imports: ImportService,
      today: IO[LocalDate] = IO(LocalDate.now())
  ): EventService = new EventService:

    private def load(tid: Long, day: LocalDate): CIO[Option[EventsPage]] =
      TournamentRepo.find(tid).flatMap {
        case None => None.pure[CIO]
        case Some(t) =>
          for
            events <- TournamentRepo.events(tid)
            counts <- TournamentRepo.entryCounts(tid)
            rows <- MatchRepo.events(tid)
          yield
            val locked = rows.filter(_.locked).map(_.id).toSet
            val codes = events.map(_.code).toSet
            Some(
              EventsPage(
                t,
                t.eventsEditable(day),
                events.map(e => EventView(e, counts.getOrElse(e.id, 0), locked(e.id))),
                EventCatalog.all.filterNot(e => codes(e.code))
              )
            )
      }

    /** Runs a change if the tournament has not started yet, then re-applies the import rules. */
    private def change(tid: Long)(
        f: (Tournament, List[Event]) => CIO[Either[String, Unit]]
    ): IO[Either[String, EventsPage]] =
      today.flatMap { day =>
        val run: CIO[Either[String, Unit]] = TournamentRepo.find(tid).flatMap {
          case None => fail("Tournament not found")
          case Some(t) if !t.eventsEditable(day) =>
            fail(s"The tournament started on ${t.startDate}, so its events can no longer be changed.")
          case Some(t) => TournamentRepo.events(tid).flatMap(es => f(t, es))
        }
        run.transact(xa).flatMap {
          case Left(err) => IO.pure(Left(err))
          case Right(_) =>
            imports.refresh(tid) *> load(tid, day).transact(xa).map(_.toRight("Tournament not found"))
        }
      }

    private def withEvent(eventId: Long)(f: (Tournament, Event, List[Event]) => CIO[Either[String, Unit]]) =
      TournamentRepo.event(eventId).transact(xa).flatMap {
        case None => IO.pure(Left("Event not found"))
        case Some(e) =>
          change(e.tournamentId) { (t, all) =>
            MatchRepo.event(e.id).flatMap {
              case Some(row) if row.locked =>
                fail(s"${e.name} has a locked draw. Unlock the draw on the Seeding & byes page first.")
              case _ => f(t, e, all)
            }
          }
      }

    def page(tid: Long): IO[Option[EventsPage]] = today.flatMap(d => load(tid, d).transact(xa))

    def checkIn(tid: Long, day: Option[LocalDate]): IO[Option[CheckInList]] =
      today.flatMap { now =>
        (for
          t <- TournamentRepo.find(tid)
          events <- TournamentRepo.events(tid)
          rows <- ImportRepo.entries(tid)
        yield t.map { t =>
          val chosen = day.filter(t.includes).getOrElse(if t.includes(now) then now else t.startDate)
          val playing = events.filter(e => e.playDate.getOrElse(t.startDate) == chosen)
          val players = playing.flatMap { e =>
            ImportService
              .withWaitList(e.maxEntries, rows.filter(_.eventId == e.id))
              .filter(v => !v.waitList && !v.row.hidden && !v.row.withdrawn)
              .flatMap(v => List(v.row.player1 -> v.row.club1) ++ v.row.player2.zip(v.row.club2))
              .map((name, club) => (name, club, e.name))
          }
          val list = players
            .groupBy(_._1)
            .toList
            .map((name, xs) => CheckInPlayer(name, xs.head._2, xs.map(_._3).distinct))
            .sortBy(p => (p.name.split(" ").last.toLowerCase, p.name.toLowerCase))
          CheckInList(chosen, t.days, list)
        }).transact(xa)
      }

    def addStandard(tid: Long, code: String): IO[Either[String, EventsPage]] =
      change(tid) { (_, events) =>
        EventCatalog.byCode(code) match
          case None                                     => fail("Unknown event")
          case Some(_) if events.exists(_.code == code) => fail("That event is already offered.")
          case Some(e) => TournamentRepo.insertEvent(tid, TournamentRepo.standardFields(e)).as(Right(()))
      }

    def addCustom(tid: Long, input: CustomEvent): IO[Either[String, EventsPage]] =
      change(tid) { (t, events) =>
        validateCustom(input, t, events) match
          case Left(err) => fail(err)
          case Right(c) =>
            val fields = EventFields(
              nextCustomCode(events.map(_.code).toSet),
              c.name,
              AgeGroup.Other,
              c.discipline,
              c.gender,
              c.maxEntries,
              c.playDate,
              custom = true,
              c.minAge,
              c.underAge,
              badminton.draw.ScoreFormat.flightsFor(c.underAge)
            )
            TournamentRepo.insertEvent(tid, fields).as(Right(()))
      }

    def update(eventId: Long, ch: EventChange): IO[Either[String, EventsPage]] =
      withEvent(eventId) { (t, e, all) =>
        val name = if e.custom then ch.name.map(_.trim).getOrElse(e.name) else e.name
        val (minAge, underAge) = if e.custom then (ch.minAge, ch.underAge) else (e.minAge, e.underAge)
        val nameError =
          if !e.custom then None
          else if name.isEmpty then Some("Give the event a name.")
          else if all.exists(o => o.id != e.id && o.name.equalsIgnoreCase(name)) then
            Some(s"There is already an event called \"$name\".")
          else None
        nameError.orElse(validateCommon(ch.maxEntries, ch.playDate, minAge, underAge, t).left.toOption) match
          case Some(err) => fail(err)
          case None =>
            TournamentRepo
              .updateEvent(
                e.id,
                EventFields(
                  e.code,
                  name,
                  e.ageGroup,
                  e.discipline,
                  e.gender,
                  ch.maxEntries,
                  ch.playDate,
                  e.custom,
                  minAge,
                  underAge
                )
              )
              .as(Right(()))
      }

    def remove(eventId: Long, confirm: Boolean): IO[Either[String, EventsPage]] =
      withEvent(eventId) { (_, e, _) =>
        TournamentRepo.entryCounts(e.tournamentId).flatMap { counts =>
          val n = counts.getOrElse(e.id, 0)
          if n > 0 && !confirm then
            fail(s"${e.name} has $n entr${
                if n == 1 then "y" else "ies"
              }. Removing it deletes them; confirm to continue.")
          else TournamentRepo.deleteEvent(e.id).as(Right(()))
        }
      }
