package badminton.draw

class ScoringSuite extends munit.FunSuite:
  import Scoring.*

  private val std = ScoreFormat.Standard
  private val oneTo30 = ScoreFormat(1, 30, extension = false)

  test("standard games: valid finishing scores"):
    List((21, 0), (21, 19), (22, 20), (29, 27), (30, 28), (30, 29), (19, 21)).foreach((a, b) =>
      assertEquals(gameError(std, a, b), None, s"$a-$b")
    )

  test("standard games: invalid scores are rejected"):
    List((21, 20), (25, 20), (31, 29), (30, 27), (20, 18), (22, 19)).foreach((a, b) =>
      assert(gameError(std, a, b).isDefined, s"$a-$b should be invalid")
    )

  test("one game to 30 with no extension: 30-29 is valid, 31-29 and 29-27 are not"):
    assertEquals(gameError(oneTo30, 30, 29), None)
    assertEquals(gameError(oneTo30, 0, 30), None)
    assert(gameError(oneTo30, 31, 29).isDefined)
    assert(gameError(oneTo30, 29, 27).isDefined)

  test("match winner: best of three"):
    assertEquals(winner(std, List((21, 15), (21, 17))), Right(Side.A))
    assertEquals(winner(std, List((19, 21), (21, 18), (20, 22))), Right(Side.B))

  test("match winner: unfinished matches and extra games are rejected"):
    assert(winner(std, List((21, 15))).left.exists(_.contains("not finished")))
    assert(winner(std, List((21, 15), (21, 10), (21, 5))).left.exists(_.contains("already won")))
    assert(winner(std, Nil).isLeft)
    assert(winner(std, List((21, 15), (25, 20))).left.exists(_.startsWith("Game 2")))

  test("match winner: a single game decides a one-game format"):
    assertEquals(winner(oneTo30, List((28, 30))), Right(Side.B))

  test("standings rank by total points scored"):
    import Standings.*
    val results = List(
      Played(1, 2, List((30, 20)), Side.A),
      Played(1, 3, List((25, 30)), Side.B),
      Played(2, 3, List((30, 29)), Side.A)
    )
    val rows = compute(List(1L, 2L, 3L), results)
    // Points scored: 1 -> 55, 2 -> 50, 3 -> 59
    assertEquals(rows.map(r => (r.entryId, r.rank, r.pointsFor)), List((3L, 1, 59), (1L, 2, 55), (2L, 3, 50)))

  test("standings: a two-way tie on points is broken by the match between them"):
    import Standings.*
    // 1 beat 2 30-29, then 2 lost again 29-30 to 1 in a second meeting: both total 59 points.
    val two =
      compute(List(1L, 2L), List(Played(1, 2, List((30, 29)), Side.A), Played(2, 1, List((29, 30)), Side.B)))
    assertEquals(two.map(r => (r.entryId, r.rank)), List((1L, 1), (2L, 2)))

  test("standings: a three-way tie on points shares the rank"):
    import Standings.*
    val tied = List(
      Played(1, 2, List((30, 29)), Side.A),
      Played(3, 1, List((30, 29)), Side.A),
      Played(2, 3, List((30, 29)), Side.A)
    )
    assertEquals(compute(List(1L, 2L, 3L), tied).map(_.rank), List(1, 1, 1))

  test("standings ignore matches of withdrawn entries"):
    import Standings.*
    val rows =
      compute(List(1L, 2L), List(Played(1, 2, List((30, 10)), Side.A), Played(1, 9, List((30, 0)), Side.A)))
    assertEquals(rows.find(_.entryId == 1L).map(_.pointsFor), Some(30))

  test("junior games to 15: win by 2, and 21 ends the game"):
    val junior = ScoreFormat.Junior
    assertEquals(junior.cap, 21)
    assertEquals(junior.describe, "Best of 3 · 15 points · win by 2, max 21")
    List((15, 0), (15, 13), (16, 14), (20, 18), (21, 19), (21, 20)).foreach((a, b) =>
      assertEquals(gameError(junior, a, b), None, s"$a-$b")
    )
    List((15, 14), (22, 20), (21, 18), (17, 14)).foreach((a, b) =>
      assert(gameError(junior, a, b).isDefined, s"$a-$b should be refused")
    )

  test("defaults: round robins 1 game to 30 (no extension), juniors' flights to 15, others to 21"):
    assertEquals(ScoreFormat.RoundRobin.describe, "1 game · 30 points · no extension")
    assertEquals(ScoreFormat.flightsFor(Some(13)), ScoreFormat.Junior)
    assertEquals(ScoreFormat.flightsFor(Some(17)), ScoreFormat.Junior)
    assertEquals(ScoreFormat.flightsFor(None), ScoreFormat.Standard)
    assertEquals(ScoreFormat.flightsFor(Some(19)), ScoreFormat.Standard)
    assertEquals(ScoreFormat.Standard.cap, 30)

  test("players change ends halfway: at 15 in one game to 30; after each game and at 11 or 8 in game 3"):
    assertEquals(ScoreFormat.RoundRobin.changeEnds, "Change ends at 15")
    assertEquals(ScoreFormat(1, 21, extension = true).changeEnds, "Change ends at 11")
    assertEquals(ScoreFormat.Standard.changeEnds, "Change ends after each game, and at 11 in game 3")
    assertEquals(ScoreFormat.Junior.changeEnds, "Change ends after each game, and at 8 in game 3")
