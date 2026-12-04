package badminton.draw

import java.time.LocalDate

/** Which days' matches are "up next": today's and any left over from earlier days, never a later day's.
  *
  * Before the tournament that is the first day (handy for testing); after it, every day. An event without a
  * day is played on the first day. On a rest day (no events) nothing new is due until the next event day.
  */
object PlayDay:

  /** The last day whose matches are shown now. */
  def lastShown(start: LocalDate, end: LocalDate, today: LocalDate): LocalDate =
    if today.isBefore(start) then start
    else if today.isAfter(end) then end
    else today

  /** True when an event on `eventDay` (None = the first day) is played on a later day than now. */
  def isLater(eventDay: Option[LocalDate], start: LocalDate, end: LocalDate, today: LocalDate): Boolean =
    eventDay.getOrElse(start).isAfter(lastShown(start, end, today))
