package badminton.db

import badminton.domain.*
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*
import doobie.implicits.javatimedrivernative.*

import java.time.LocalDate

/** A custom or edited event as stored; the code is generated for custom events. */
final case class EventFields(
    code: String,
    name: String,
    ageGroup: AgeGroup,
    discipline: Discipline,
    gender: Option[Gender],
    maxEntries: Int,
    playDate: Option[LocalDate],
    custom: Boolean,
    minAge: Option[Int],
    underAge: Option[Int],
    /** Scoring if the event plays flights; juniors default to 15 points (ScoreFormat.flightsFor). */
    flightFormat: badminton.draw.ScoreFormat = badminton.draw.ScoreFormat.Standard
)

/** SQL for tournaments and their events. No business rules here. */
object TournamentRepo:

  private given Meta[AgeGroup] = Meta[String].timap(AgeGroup.valueOf)(_.toString)
  private given Meta[Discipline] = Meta[String].timap(Discipline.valueOf)(_.toString)
  private given Meta[Gender] = Meta[String].timap(Gender.valueOf)(_.toString)

  private val cols = fr"id, name, start_date, end_date, venue, show_on_website, min_matches"
  private type Row = (Long, String, LocalDate, LocalDate, String, Boolean, Option[Int])

  private val eventCols =
    fr"""id, tournament_id, code, name, age_group, discipline, gender, max_entries, play_date, custom, min_age,
         under_age"""

  /** Inserts the tournament and all standard events in one transaction. */
  def create(input: NewTournament): ConnectionIO[Tournament] =
    for
      id <- sql"""INSERT INTO tournaments (name, start_date, end_date, venue, min_matches)
                  VALUES (${input.name}, ${input.startDate}, ${input.endDate}, ${input.venue},
                          ${input.minMatches.flatten})""".update
        .withUniqueGeneratedKeys[Long]("id")
      _ <- EventCatalog.all.traverse_(e => insertEvent(id, standardFields(e)))
    yield Tournament(
      id,
      input.name,
      input.startDate,
      input.endDate,
      input.venue,
      minMatches = input.minMatches.flatten
    )

  def standardFields(e: EventDef): EventFields =
    EventFields(
      e.code,
      e.name,
      e.ageGroup,
      e.discipline,
      e.gender,
      e.maxEntries,
      None,
      false,
      e.ageRule.minAge,
      e.ageRule.underAge,
      badminton.draw.ScoreFormat.flightsFor(e.ageRule.underAge)
    )

  def update(id: Long, input: NewTournament): ConnectionIO[Option[Tournament]] =
    val setMin = input.minMatches.fold(fr"")(m => fr", min_matches = $m")
    (fr"""UPDATE tournaments SET name = ${input.name}, start_date = ${input.startDate},
            end_date = ${input.endDate}, venue = ${input.venue}""" ++ setMin ++ fr"WHERE id = $id").update.run
      .flatMap(n => if n == 0 then None.pure[ConnectionIO] else find(id))

  /** Events, registrations, players, entries, matches and the change log go with it (ON DELETE CASCADE). */
  def delete(id: Long): ConnectionIO[Boolean] =
    sql"DELETE FROM tournaments WHERE id = $id".update.run.map(_ > 0)

  def setShowOnWebsite(id: Long, show: Boolean): ConnectionIO[Option[Tournament]] =
    sql"UPDATE tournaments SET show_on_website = $show WHERE id = $id".update.run
      .flatMap(n => if n == 0 then None.pure[ConnectionIO] else find(id))

  def insertEvent(tournamentId: Long, e: EventFields): ConnectionIO[Long] =
    sql"""INSERT INTO events (tournament_id, code, name, age_group, discipline, gender, max_entries, play_date,
                              custom, min_age, under_age, fl_games, fl_points, fl_extension)
          VALUES ($tournamentId, ${e.code}, ${e.name}, ${e.ageGroup}, ${e.discipline}, ${e.gender},
                  ${e.maxEntries}, ${e.playDate}, ${e.custom}, ${e.minAge}, ${e.underAge},
                  ${e.flightFormat.games}, ${e.flightFormat.points}, ${e.flightFormat.extension})""".update
      .withUniqueGeneratedKeys[Long]("id")

  def updateEvent(eventId: Long, e: EventFields): ConnectionIO[Unit] =
    sql"""UPDATE events SET name = ${e.name}, age_group = ${e.ageGroup}, discipline = ${e.discipline},
            gender = ${e.gender}, max_entries = ${e.maxEntries}, play_date = ${e.playDate},
            min_age = ${e.minAge}, under_age = ${e.underAge}
          WHERE id = $eventId""".update.run.void

  def deleteEvent(eventId: Long): ConnectionIO[Unit] =
    sql"DELETE FROM events WHERE id = $eventId".update.run.void

  /** Clears event days that fall outside the tournament's dates (after the dates change). */
  def clearDaysOutside(tid: Long, start: LocalDate, end: LocalDate): ConnectionIO[Int] =
    sql"""UPDATE events SET play_date = NULL
          WHERE tournament_id = $tid AND (play_date < $start OR play_date > $end)""".update.run

  def list: ConnectionIO[List[Tournament]] =
    (fr"SELECT" ++ cols ++ fr"FROM tournaments ORDER BY start_date DESC, id DESC")
      .query[Row]
      .map(Tournament.apply)
      .to[List]

  /** Tournaments switched on for the public website, newest first. */
  def shown: ConnectionIO[List[Tournament]] =
    (fr"SELECT" ++ cols ++ fr"FROM tournaments WHERE show_on_website ORDER BY start_date DESC, id DESC")
      .query[Row]
      .map(Tournament.apply)
      .to[List]

  def find(id: Long): ConnectionIO[Option[Tournament]] =
    (fr"SELECT" ++ cols ++ fr"FROM tournaments WHERE id = $id")
      .query[Row]
      .map(Tournament.apply)
      .option

  private type EventRowT =
    (
        Long,
        Long,
        String,
        String,
        AgeGroup,
        Discipline,
        Option[Gender],
        Int,
        Option[LocalDate],
        Boolean,
        Option[Int],
        Option[Int]
    )

  def events(tournamentId: Long): ConnectionIO[List[Event]] =
    (fr"SELECT" ++ eventCols ++ fr"FROM events WHERE tournament_id = $tournamentId ORDER BY custom, id")
      .query[EventRowT]
      .map(Event.apply)
      .to[List]

  def event(eventId: Long): ConnectionIO[Option[Event]] =
    (fr"SELECT" ++ eventCols ++ fr"FROM events WHERE id = $eventId").query[EventRowT].map(Event.apply).option

  /** Number of entries per event of the tournament (all entries, including hidden ones). */
  def entryCounts(tournamentId: Long): ConnectionIO[Map[Long, Int]] =
    sql"""SELECT e.id, count(en.id)::int FROM events e LEFT JOIN entries en ON en.event_id = e.id
          WHERE e.tournament_id = $tournamentId GROUP BY e.id"""
      .query[(Long, Int)]
      .to[List]
      .map(_.toMap)
