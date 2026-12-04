package badminton.draw

import java.time.Instant

class RestSuite extends munit.FunSuite:
  private val t0 = Instant.parse("2026-12-05T15:00:00Z")
  private def min(n: Int) = t0.plusSeconds(n * 60L)

  test("ready rest minutes after the last played match; nothing to wait for before the first match"):
    assertEquals(Rest.readyAt(Some(t0), 10, None), Some(min(10)))
    assertEquals(Rest.readyAt(None, 10, None), None)
    assert(Rest.resting(Some(min(10)), min(5)))
    assert(!Rest.resting(Some(min(10)), min(10)))

  test("the admin's adjustment wins, but only if made after the last match"):
    assertEquals(Rest.readyAt(Some(t0), 10, Some((min(2), min(2)))), Some(min(2)), "ready now")
    assertEquals(Rest.readyAt(Some(t0), 10, Some((min(20), min(3)))), Some(min(20)), "+10 min")
    assertEquals(
      Rest.readyAt(Some(min(30)), 10, Some((min(2), min(2)))),
      Some(min(40)),
      "older than the last match"
    )

  test("juniors are events for under-17s or younger"):
    assert(Rest.isJunior(Some(13)))
    assert(Rest.isJunior(Some(17)))
    assert(!Rest.isJunior(None))
    assert(!Rest.isJunior(Some(19)))
