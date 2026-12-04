package badminton.draw

class DrawSuite extends munit.FunSuite:

  private def state(specs: List[MatchSpec], winners: Map[String, Side] = Map.empty): List[MatchState] =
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

  test("bracket sizes: 8 minimum, then powers of two up to 64"):
    assertEquals(List(8, 9, 12, 16, 17, 33, 64).map(FlightDraw.bracketSize), List(8, 16, 16, 16, 32, 64, 64))

  test("bracket lines follow the Excel generic brackets; seeds 1 and 2 only meet in the final"):
    assertEquals(FlightDraw.bracketPositions(8), List(1, 8, 5, 4, 3, 6, 7, 2))
    assertEquals(FlightDraw.bracketPositions(16), List(1, 16, 9, 8, 5, 12, 13, 4, 3, 14, 11, 6, 7, 10, 15, 2))
    // Excel 32 sheet: same round-1 pairs in the same order (it lists a few pairs the other way up).
    val excel32 = List(1, 32, 16, 17, 9, 24, 25, 8, 5, 28, 21, 12, 13, 20, 29, 4, 3, 30, 19, 14, 11, 22, 27,
      6, 7, 26, 23, 10, 15, 18, 31, 2)
    assertEquals(
      FlightDraw.bracketPositions(32).grouped(2).map(_.toSet).toList,
      excel32.grouped(2).map(_.toSet).toList
    )
    List(8, 16, 32, 64).foreach { size =>
      val p = FlightDraw.bracketPositions(size)
      assertEquals(p.sorted, (1 to size).toList, s"size $size")
      assert(p.grouped(2).forall(pair => pair.sum == size + 1), s"size $size: seed s plays ${size} + 1 - s")
      assert(
        p.take(size / 2).contains(1) && p.drop(size / 2).contains(2),
        s"size $size: 1 and 2 in opposite halves"
      )
    }

  test("8 entries: 4 round-1 matches, flights A and C in round 2, and one final per flight"):
    val specs = FlightDraw.build((1L to 8L).toList, Set.empty).toOption.get
    assertEquals(specs.count(_.stage == "R1"), 4)
    assertEquals(specs.filter(_.round == 2).map(_.code).sorted, List("A2-1", "A2-2", "C2-1", "C2-2"))
    assertEquals(specs.filter(_.round == 3).map(_.code).sorted, List("A3-1", "B3-1", "C3-1", "D3-1"))
    assertEquals(specs.find(_.code == "R1-1").map(m => (m.sideA, m.sideB)), Some((Some(1L), Some(8L))))
    assertEquals(specs.find(_.code == "R1-2").map(m => (m.sideA, m.sideB)), Some((Some(5L), Some(4L))))
    assertEquals(specs.find(_.code == "R1-4").map(m => (m.sideA, m.sideB)), Some((Some(7L), Some(2L))))

  test("routing: round-1 winners to A and losers to C; round-2 losers drop to B and D"):
    val specs = FlightDraw.build((1L to 8L).toList, Set.empty).toOption.get
    // Top seed wins every match it plays; seed 8 loses R1 then wins in C.
    val winners = Map(
      "R1-1" -> Side.A,
      "R1-2" -> Side.B, // 5 v 4: seed 4 wins
      "R1-3" -> Side.A,
      "R1-4" -> Side.B, // 7 v 2: seed 2 wins
      "A2-1" -> Side.A,
      "A2-2" -> Side.A, // 3 v 2: seed 3 wins
      "C2-1" -> Side.A,
      "C2-2" -> Side.A
    )
    val r = Progression.resolve(state(specs, winners))
    assertEquals(r("A2-1").a, Slot.Filled(1)) // winner of 1 v 8
    assertEquals(r("C2-1").a, Slot.Filled(8)) // loser of 1 v 8
    assertEquals(r("B3-1").a, Slot.Filled(4)) // lost A2-1 to seed 1 -> Flight B
    assertEquals(r("A3-1").b, Slot.Filled(3)) // seed 3 beat seed 2 in A2-2
    assertEquals(r("D3-1").a, Slot.Filled(5)) // lost R1 to 4, then lost C2-1 to 8 -> Flight D
    assertEquals(r("A3-1").winner, Slot.Unknown) // final not played yet

  test("12 entries: the 4 top seeds get byes by default and go straight to round 2"):
    val specs = FlightDraw.build((1L to 12L).toList, Set.empty).toOption.get
    val r = Progression.resolve(state(specs))
    assertEquals(r("R1-1").a, Slot.Filled(1))
    assertEquals(r("R1-1").b, Slot.Empty)
    assert(r("R1-1").isBye)
    assertEquals(r("A2-1").a, Slot.Filled(1)) // seed 1 advanced on the bye
    assertEquals(r("C2-1").a, Slot.Empty) // nobody lost the bye match

  test("a player with a round-1 bye who loses round 2 still drops to Flight B"):
    val specs = FlightDraw.build((1L to 12L).toList, Set.empty).toOption.get
    val r1 = specs.filter(_.stage == "R1").map(_.code).map(_ -> Side.A).toMap
    val r = Progression.resolve(state(specs, r1 + ("A2-1" -> Side.B)))
    val a21 = r("A2-1")
    assertEquals(a21.a, Slot.Filled(1))
    assertEquals(r("B3-1").a, Slot.Filled(1))

  test("byes chosen by the admin must match the number the bracket needs"):
    val seeded = (1L to 12L).toList
    assert(FlightDraw.build(seeded, Set(1L, 2L, 3L)).left.exists(_.contains("exactly 4 byes")))
    val custom = FlightDraw.build(seeded, Set(5L, 6L, 7L, 8L)).toOption.get
    val byes = custom
      .filter(m => m.stage == "R1" && (m.sideA.isEmpty || m.sideB.isEmpty))
      .flatMap(m => m.sideA.orElse(m.sideB))
      .toSet
    assertEquals(byes, Set(5L, 6L, 7L, 8L))

  test("fewer than 8 entries cannot use flights"):
    assert(FlightDraw.build((1L to 7L).toList, Set.empty).isLeft)

  test("64 entries: 32 round-1 matches and flights of 16 with four rounds each"):
    val specs = FlightDraw.build((1L to 64L).toList, Set.empty).toOption.get
    assertEquals(specs.count(_.stage == "R1"), 32)
    assertEquals(specs.filter(_.stage == "A").map(_.round).max, 6)
    assertEquals(specs.filter(_.stage == "D").size, 8 + 4 + 2 + 1)

  test("round robin: everyone plays everyone once; odd numbers sit out in turn"):
    List(2, 3, 4, 5, 6, 7).foreach { n =>
      val ids = (1L to n.toLong).toList
      val ms = RoundRobin.build(ids)
      val pairs = ms.map(m => Set(m.sideA.get, m.sideB.get))
      assertEquals(pairs.size, n * (n - 1) / 2, s"n=$n")
      assertEquals(pairs.distinct.size, pairs.size, s"n=$n duplicates")
      ms.groupBy(_.round).values.foreach { round =>
        val players = round.flatMap(m => List(m.sideA.get, m.sideB.get))
        assertEquals(players.distinct.size, players.size, s"n=$n someone plays twice in a round")
      }
    }

  test("round robin with one entry has no matches"):
    assertEquals(RoundRobin.build(List(1L)), Nil)

  test("more than 16 entries: Flight A has a third-place match for the semi-final losers"):
    val specs = FlightDraw.build((1L to 17L).toList, Set.empty).toOption.get
    val third = specs.find(_.code == FlightDraw.ThirdPlaceCode).get
    assertEquals(third.stage, "A")
    assertEquals(third.round, 5) // same round as the Flight A final of a 32 draw
    assertEquals((third.sourceA, third.sourceB), (Some("L:A4-1"), Some("L:A4-2")))
    assertEquals(specs.count(_.code.contains("3RD")), 1, "only Flight A")
    // Side A wins everything: the semi-final losers meet for third place.
    val winners = specs.map(_.code -> Side.A).toMap
    val r = Progression.resolve(state(specs, winners))
    assertEquals(r(FlightDraw.ThirdPlaceCode).a, r("A4-1").loser)
    assertEquals(r(FlightDraw.ThirdPlaceCode).b, r("A4-2").loser)
    assert(r(FlightDraw.ThirdPlaceCode).playable)

  test("16 or fewer entries: no third-place match"):
    List(8, 12, 16).foreach { n =>
      val specs = FlightDraw.build((1L to n.toLong).toList, Set.empty).toOption.get
      assert(!specs.exists(_.code == FlightDraw.ThirdPlaceCode), s"n=$n")
    }

  test("labels: the third-place match is named, and the Flight A semi-finals say where the loser goes"):
    import badminton.db.MatchRow
    import badminton.service.Views
    val specs = FlightDraw.build((1L to 17L).toList, Set.empty).toOption.get
    val rows = specs.zipWithIndex.map { (s, i) =>
      MatchRow(
        i.toLong,
        1,
        s.code,
        s.stage,
        s.round,
        s.position,
        s.sideA,
        s.sideB,
        s.sourceA,
        s.sourceB,
        false,
        false,
        None,
        None,
        false,
        None,
        None,
        None,
        false,
        None,
        None
      )
    }
    val last = rows.groupBy(_.stage).view.mapValues(_.map(_.round).max).toMap
    def row(code: String) = rows.find(_.code == code).get
    assertEquals(Views.label(row(FlightDraw.ThirdPlaceCode), last), "Flight A · 3rd place")
    assertEquals(Views.label(row("A5-1"), last), "Flight A · Final")
    assertEquals(Views.label(row("A4-1"), last), "Flight A · Semifinal")
    assertEquals(Views.routeNote(row("A4-1"), Some(5)), "Winner → Final · Loser → 3rd place match")
    assertEquals(Views.routeNote(row("B4-1"), Some(5)), "")
