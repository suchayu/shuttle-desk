package badminton.draw

/** Real-wins routing (as in the Excel generic brackets): byes don't count, losers drop by real wins. */
class RealWinsSuite extends munit.FunSuite:

  // 12 entries in a 16 draw: seeds 1-4 have round-1 byes. Entry ids are the seed numbers.
  // R1-1: 1 v bye, R1-2: 9 v 8, R1-3: 5 v 12, R1-4: bye v 4, R1-5: 3 v bye, R1-6: 11 v 6, R1-7: 7 v 10,
  // R1-8: bye v 2. A2-1 = W:R1-1 v W:R1-2, C2-1 = L:R1-1 v L:R1-2, B3-1 = L:A2-1 v L:A2-2, ...
  private val specs = FlightDraw.build((1L to 12L).toList, Set.empty).toOption.get
  private val r1 = specs.filter(_.stage == "R1").map(_.code -> Side.A).toMap +
    ("R1-4" -> Side.B) + ("R1-8" -> Side.B) // byes: the player wins; others: side A (9, 5, 11, 7) wins

  private def state(winners: Map[String, Side]): List[MatchState] =
    specs.map(s =>
      MatchState(
        s.code,
        s.round,
        s.position,
        s.sourceA,
        s.sourceB,
        s.sideA,
        s.sideB,
        false,
        false,
        winners.get(s.code)
      )
    )
  private def run(winners: Map[String, Side]) = Progression.run(state(winners), realWins = true)

  test("a place kept from a bye waits until the bye player's first real match"):
    val r = run(r1).matches
    assertEquals(r("C2-1").a, Slot.Unknown) // kept for seed 1 (bye in R1-1)
    assertEquals(r("C2-1").b, Slot.Filled(8)) // lost R1-2
    assert(!r("C2-1").isBye, "no automatic bye")

  test("a bye player who loses their first real match drops to C, not B; their B place stays empty"):
    val r = run(r1 + ("A2-1" -> Side.B)).matches // 9 beats seed 1
    assertEquals(r("C2-1").a, Slot.Filled(1))
    assertEquals(r("B3-1").a, Slot.Open)
    assertEquals(r("C2-1").b, Slot.Filled(8))
    assert(r("C2-1").playable)

  test(
    "a player with one real win who loses in A drops to B; the C place kept for the bye player stays empty"
  ):
    val r = run(r1 + ("A2-1" -> Side.A)).matches // seed 1 beats 9
    assertEquals(r("B3-1").a, Slot.Filled(9))
    assertEquals(r("C2-1").a, Slot.Open)
    assert(!r("C2-1").isBye && !r("C2-1").playable, "8 waits for the admin: no bye")

  test("a bye player who wins A2 and loses A3 (one real win) takes the first empty place in B"):
    val w = r1 ++ Map(
      "A2-1" -> Side.A, // 1 beats 9 -> 9 to B3-1
      "A2-2" -> Side.B, // 4 beats 5 -> 5 to B3-1
      "A2-3" -> Side.B, // 11 beats seed 3 (bye, no real win) -> 3 to C, B3-2 place 1 empty
      "A3-1" -> Side.B // 4 beats 1 (one real win) -> 1 to Flight B
    )
    val res = run(w)
    assertEquals(res.matches("C2-3").a, Slot.Filled(3))
    assertEquals(res.matches("B3-2").a, Slot.Filled(1))
    assertEquals(res.unplaced, Nil)

  test("no empty place in the flight: the player is listed for the admin"):
    val w = r1 ++ Map(
      "A2-1" -> Side.A,
      "A2-2" -> Side.B,
      "A2-3" -> Side.A, // 3 beats 11 -> 11 to B3-2
      "A2-4" -> Side.B, // 2 beats 7 -> 7 to B3-2
      "A3-1" -> Side.B // 4 beats 1: one real win, but B is full
    )
    val res = run(w)
    assertEquals(res.unplaced, List(Unplaced(1, "B", "A3-1")))
    assertEquals(res.matches("B3-2").a, Slot.Filled(11))
    assertEquals(res.matches("B3-2").b, Slot.Filled(7))

  test("two real wins in A: the loser is out"):
    val w = r1 ++ Map("A2-1" -> Side.B, "A2-2" -> Side.B, "A3-1" -> Side.B) // 9 (R1-2, A2-1) loses to 4
    val res = run(w)
    assertEquals(res.unplaced, Nil)
    assert(
      !res.matches.values.exists(r =>
        r.code.startsWith("B") && (r.a == Slot.Filled(9) || r.b == Slot.Filled(9))
      )
    )

  test("a bye player who lost in A and then loses in C (still no real win) drops to D"):
    val w = r1 ++ Map("A2-1" -> Side.B, "C2-1" -> Side.B) // 9 beats 1; 8 beats 1 in C
    val r = run(w).matches
    assertEquals(r("D3-1").a, Slot.Filled(1))

  test("round-1 losers still go to C and C round-2 losers to D"):
    val w = r1 ++ Map("A2-1" -> Side.B, "C2-1" -> Side.A) // 1 beats 8 in C
    val r = run(w).matches
    assertEquals(r("C3-1").a, Slot.Filled(1))
    assertEquals(r("D3-1").a, Slot.Filled(8))

  test("fixed routing (draws locked earlier) is unchanged: byes leave byes"):
    val r = Progression.resolve(state(r1 + ("A2-1" -> Side.B)))
    assertEquals(r("B3-1").a, Slot.Filled(1))
    assertEquals(r("C2-1").a, Slot.Empty)

  test("a place the admin left empty is an empty place, never a bye"):
    val st = state(r1).map(m => if m.code == "C2-2" then m.copy(manualB = true, openB = true) else m)
    val r = Progression.resolve(st, realWins = true)
    assertEquals(r("C2-2").b, Slot.Open)
    assert(!r("C2-2").isBye && !r("C2-2").playable)

  test("a player moved by hand to another place in D still keeps their C matches (played results stay)"):
    // Seed 1 (bye) loses A2-1 -> C2-1; loses C2-1 to 8 -> D3-1. The admin moves 1 into D3-2's empty place.
    val w = r1 ++ Map("A2-1" -> Side.B, "C2-1" -> Side.B)
    val st = state(w).map {
      case m if m.code == "D3-1" => m.copy(manualA = true, openA = true)
      case m if m.code == "D3-2" => m.copy(sideB = Some(1L), manualB = true)
      case m                     => m
    }
    val res = Progression.run(st, realWins = true)
    assertEquals(res.matches("C2-1").a, Slot.Filled(1))
    assertEquals(res.matches("C2-1").winner, Slot.Filled(8))
    assertEquals(res.matches("D3-1").a, Slot.Open)
    assertEquals(res.matches("D3-2").b, Slot.Filled(1))
    assertEquals(res.unplaced, Nil)

  test("a player moved by hand into B after losing in A is not also dropped to C"):
    val w = r1 + ("A2-1" -> Side.B) // seed 1 (bye) loses: would drop to C2-1
    val st = state(w).map(m => if m.code == "B3-2" then m.copy(sideA = Some(1L), manualA = true) else m)
    val r = Progression.run(st, realWins = true).matches
    assertEquals(r("B3-2").a, Slot.Filled(1))
    assertNotEquals(r("C2-1").a, Slot.Filled(1))
