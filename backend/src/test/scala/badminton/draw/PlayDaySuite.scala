package badminton.draw

import java.time.LocalDate

class PlayDaySuite extends munit.FunSuite:
  // A three-day tournament, Fri 4 – Sun 6 Dec.
  private val fri = LocalDate.of(2026, 12, 4)
  private val sat = fri.plusDays(1)
  private val sun = fri.plusDays(2)
  private def later(day: Option[LocalDate], today: LocalDate) = PlayDay.isLater(day, fri, sun, today)

  test("before the tournament only the first day's matches are up next (events without a day too)"):
    val before = fri.minusDays(3)
    assert(!later(Some(fri), before))
    assert(!later(None, before))
    assert(later(Some(sat), before))
    assert(later(Some(sun), before))

  test("during the tournament: today's matches and leftovers from earlier days, never a later day's"):
    assert(!later(Some(sat), sat))
    assert(!later(Some(fri), sat), "a Friday match not yet played still shows on Saturday")
    assert(!later(None, sat))
    assert(later(Some(sun), sat))
    assert(!later(Some(sun), sun))

  test("after the tournament every day's leftovers show"):
    assert(!later(Some(sun), sun.plusDays(1)))
    assert(!later(Some(fri), sun.plusDays(1)))

  test("a rest day (no events) shows nothing new: the next event day waits for its date"):
    // Events Fri and Sun only; on Saturday Sunday's matches are still later.
    assert(later(Some(sun), sat))
    assertEquals(PlayDay.lastShown(fri, sun, sat), sat)

  test("a one-day tournament: everything is today's"):
    assert(!later(None, fri.minusDays(1)) && !PlayDay.isLater(Some(fri), fri, fri, fri.plusDays(5)))
