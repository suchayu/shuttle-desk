package badminton.domain

import java.time.LocalDate
import java.time.temporal.ChronoUnit

final case class Tournament(
    id: Long,
    name: String,
    startDate: LocalDate,
    endDate: LocalDate,
    venue: String = "",
    /** Listed in the public website's tournament picker. */
    showOnWebsite: Boolean = false
):
  /** Every day of the tournament, first to last. */
  def days: List[LocalDate] =
    Iterator.iterate(startDate)(_.plusDays(1)).takeWhile(!_.isAfter(endDate)).toList
  def includes(day: LocalDate): Boolean = !day.isBefore(startDate) && !day.isAfter(endDate)

  /** Events can be added, removed or edited only before the first day. */
  def eventsEditable(today: LocalDate): Boolean = today.isBefore(startDate)

final case class Event(
    id: Long,
    tournamentId: Long,
    code: String,
    name: String,
    ageGroup: AgeGroup,
    discipline: Discipline,
    gender: Option[Gender],
    maxEntries: Int,
    playDate: Option[LocalDate] = None,
    custom: Boolean = false,
    minAge: Option[Int] = None,
    underAge: Option[Int] = None
):
  def ageRule: AgeRule = AgeRule(minAge, underAge)

/** Used to create a tournament and to change its details (name, dates, venue). */
final case class NewTournament(name: String, startDate: LocalDate, endDate: LocalDate, venue: String = "")

object NewTournament:
  /** A one-day tournament. */
  def apply(name: String, day: LocalDate): NewTournament = NewTournament(name, day, day, "")

  val MaxDays = 15

  /** Returns the cleaned-up input, or a message saying what is wrong. */
  def validate(input: NewTournament): Either[String, NewTournament] =
    val name = input.name.trim
    val venue = input.venue.trim
    if name.isEmpty then Left("Tournament name is required")
    else if name.length > 200 then Left("Tournament name must be 200 characters or fewer")
    else if venue.length > 200 then Left("Venue must be 200 characters or fewer")
    else if input.endDate.isBefore(input.startDate) then Left("The end date cannot be before the start date.")
    else if ChronoUnit.DAYS.between(input.startDate, input.endDate) >= MaxDays then
      Left(s"A tournament can run for at most $MaxDays days.")
    else Right(input.copy(name = name, venue = venue))
