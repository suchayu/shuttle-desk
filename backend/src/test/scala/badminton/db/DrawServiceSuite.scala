package badminton.db

import badminton.domain.NewTournament
import badminton.draw.{ScoreFormat, Side}
import badminton.service.*
import cats.effect.IO
import cats.syntax.all.*
import doobie.Transactor

import java.time.LocalDate

class DrawServiceSuite extends PostgresSuite:
  private val csv = scala.io.Source.fromResource("registrations-test.csv").mkString

  /** A tournament with the test file imported; returns (tournament id, event id by code). */
  private def setup(xa: Transactor[IO]): IO[(Long, Map[String, Long])] =
    for
      tid <- TournamentService(xa)
        .create(NewTournament("Draw test", LocalDate.of(2026, 5, 16)))
        .map(_.toOption.get.id)
      _ <- ImportService(xa).importCsv(tid, "test.csv", csv)
      events <- TournamentService(xa).events(tid).map(_.get)
    yield (tid, events.map(e => e.code -> e.id).toMap)

  private def win(draws: DrawService, m: MatchView, side: Side = Side.A): IO[MatchView] =
    val games = if side == Side.A then List((21, 10), (21, 12)) else List((10, 21), (12, 21))
    draws.result(m.id, games).map(r => r.fold(e => fail(s"${m.code}: $e"), identity))

  test("MS (13 players) gets flights with 3 byes; results move players between flights"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        before <- draws.eventDraw(ev("MS")).map(_.get)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        r1 = locked.matches.filter(_.stage == "R1")
        playable = r1.filter(_.status == "Ready")
        _ <- playable.foldLeft(IO.unit)((acc, m) => acc *> win(draws, m).void)
        after <- draws.eventDraw(ev("MS")).map(_.get)
      yield
        assertEquals(before.plannedFormat, "Flights")
        assertEquals(before.byesNeeded, 3)
        assertEquals(r1.size, 8)
        assertEquals(r1.count(_.status == "Bye"), 3)
        val a2 = after.matches.filter(m => m.stage == "A" && m.round == 2)
        val c2 = after.matches.filter(m => m.stage == "C" && m.round == 2)
        assert(a2.forall(_.status == "Ready"), a2.map(_.status).toString)
        // 5 played R1 matches give 5 losers in C; one C2 slot faces a bye.
        assertEquals(c2.flatMap(_.entryIds).size, 5)
        assertEquals(
          after.matches.find(_.code == "R1-1").flatMap(_.a).map(_.entryId),
          Some(locked.entries.head.id)
        )
    }

  test("a result that is not a valid score is refused"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        m = locked.matches.find(_.status == "Ready").get
        r <- draws.result(m.id, List((25, 20), (21, 15)))
      yield assert(r.left.exists(_.contains("Game 1")), r.toString)
    }

  test("round robin with one game to 30, no extension; standings by total points"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        _ <- draws.setFormat(ev("WS"), ScoreFormat(1, 30, extension = false))
        locked <- draws.lock(ev("WS")).map(_.toOption.get)
        ms = locked.matches
        bad <- draws.result(ms.head.id, List((31, 29)))
        _ <- draws.result(ms.head.id, List((30, 29)))
        _ <- draws.result(ms(1).id, List((12, 30)))
        view <- draws.eventDraw(ev("WS")).map(_.get)
        changeFormat <- draws.setFormat(ev("WS"), ScoreFormat.Standard)
      yield
        assertEquals(locked.plannedFormat, "RoundRobin")
        assertEquals(ms.size, 15)
        assert(bad.isLeft)
        val top = view.standings.head
        assertEquals(top.pointsFor, 30)
        assert(view.standings.map(_.pointsFor) == view.standings.map(_.pointsFor).sorted.reverse)
        assert(changeFormat.left.exists(_.contains("cannot change")))
    }

  test("results desk: call to a court, the court is busy until the result is saved"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        _ <- draws.lock(ev("MS"))
        desk <- draws.desk(tid).map(_.get)
        first = desk.queue.head.matchView
        second = desk.queue(1).matchView
        called <- draws.call(first.id, 1)
        clash <- draws.call(second.id, 1)
        noCourt <- draws.call(second.id, 99)
        busy <- draws.desk(tid).map(_.get)
        _ <- win(draws, first)
        free <- draws.desk(tid).map(_.get)
      yield
        assertEquals(called.map(_.status), Right("OnCourt"))
        assert(clash.left.exists(_.contains("still in use")))
        assert(noCourt.isLeft)
        assertEquals(busy.courts.head.current.map(_.id), Some(first.id))
        assertEquals(free.courts.head.current, None)
        assertEquals(free.recent.head.id, first.id)
    }

  test("correcting a played result previews and then applies the downstream change, logging it"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        ready = locked.matches.filter(m => m.stage == "R1" && m.status == "Ready")
        _ <- ready.foldLeft(IO.unit)((acc, m) => acc *> win(draws, m).void)
        a2 <- draws
          .eventDraw(ev("MS"))
          .map(_.get.matches.filter(m => m.stage == "A" && m.round == 2 && m.status == "Ready"))
        played <- win(draws, a2.head)
        // Flip a round-1 result that fed the played A2 match.
        source = locked.matches
          .find(m => m.status == "Ready" && played.entryIds.exists(m.entryIds.contains))
          .get
        preview <- draws.previewCorrection(source.id, List((10, 21), (12, 21)))
        noReason <- draws.correct(source.id, List((10, 21), (12, 21)), "  ")
        fixed <- draws.correct(source.id, List((10, 21), (12, 21)), "Players reported the wrong winner")
        after <- draws.eventDraw(ev("MS")).map(_.get)
        log <- draws.changes(tid).map(_.get)
      yield
        assert(preview.exists(_.exists(_.contains("needs replay"))), preview.toString)
        assert(noReason.isLeft)
        assertEquals(fixed.map(_.winner), Right(Some("B")))
        assert(after.matches.find(_.id == played.id).exists(m => m.needsReplay && m.winner.isEmpty))
        assert(log.exists(_.why == "Players reported the wrong winner"))
    }

  test("swapping two players between unplayed matches and a walkover are logged"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        ready = locked.matches.filter(_.status == "Ready")
        (m1, m2) = (ready.head, ready(1))
        swapped <- draws.swap(m1.id, Side.B, m2.id, Side.B, "Same club in round 1")
        after <- draws.eventDraw(ev("MS")).map(_.get)
        wo <- draws.walkover(m1.id, Side.A, "Injured")
        log <- draws.changes(tid).map(_.get)
      yield
        assertEquals(swapped, Right(()))
        assertEquals(after.matches.find(_.id == m1.id).flatMap(_.b), m2.b)
        assertEquals(after.matches.find(_.id == m2.id).flatMap(_.b), m1.b)
        assertEquals(wo.map(_.walkover), Right(true))
        assert(log.map(_.why).contains("Same club in round 1"))
        assert(log.map(_.why).contains("Injured"))
    }

  test("a player can be moved into a bye; their old place stays empty (no automatic bye)"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        bye = locked.matches.find(m => m.stage == "R1" && m.status == "Bye").get
        emptySide = if bye.a.isEmpty then Side.A else Side.B
        donor = locked.matches.find(m => m.stage == "R1" && m.status == "Ready").get
        moved <- draws.swap(bye.id, emptySide, donor.id, Side.B, "Give the top seed a match")
        noReason <- draws.swap(bye.id, emptySide, donor.id, Side.B, " ")
        after <- draws.eventDraw(ev("MS")).map(_.get)
        log <- draws.changes(tid).map(_.get)
      yield
        assertEquals(moved, Right(()))
        assert(noReason.isLeft)
        val nowPlaying = after.matches.find(_.id == bye.id).get
        val left = after.matches.find(_.id == donor.id).get
        assertEquals(nowPlaying.status, "Ready")
        assertEquals(nowPlaying.entryIds, (bye.entryIds ++ donor.b.map(_.entryId)).toSet)
        // Draws locked now use real-wins routing: the place left behind is empty for the admin, not a bye.
        assertEquals(left.status, "Waiting")
        assertEquals(left.a, donor.a)
        assert(left.bOpen && left.bNote == Views.EmptyPlace)
        assert(log.exists(c => c.what.contains("into the bye") && c.what.contains("is now empty")))
    }

  test(
    "real-wins routing: a bye player who loses their first real match goes to C; the admin moves a player across flights"
  ):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        top = locked.entries.head.id // seed 1: round-1 bye in R1-1
        _ <- locked.matches.filter(m => m.stage == "R1" && m.status == "Ready").traverse_(m => win(draws, m))
        a21 <- draws.eventDraw(ev("MS")).map(_.get.matches.find(_.code == "A2-1").get)
        _ <- win(draws, a21, if a21.a.exists(_.entryId == top) then Side.B else Side.A)
        mid <- draws.eventDraw(ev("MS")).map(_.get.matches)
        c21 = mid.find(_.code == "C2-1").get
        b31 = mid.find(_.code == "B3-1").get
        moved <- draws.swap(b31.id, Side.A, c21.id, Side.B, "Even out Flight B")
        after <- draws.eventDraw(ev("MS")).map(_.get.matches)
        undone <- draws.restoreSide(c21.id, Side.B, "Put the place back")
        log <- draws.changes(tid).map(_.get.map(_.what))
      yield
        assert(undone.isRight, undone.toString)
        // Back to automatic, but its natural player is already placed by hand in B3-1: not in two places.
        assert(undone.toOption.get.b.isEmpty && undone.toOption.get.bOpen, undone.toString)
        assertEquals(c21.a.map(_.entryId), Some(top)) // dropped to C, not B
        assert(b31.a.isEmpty && b31.aOpen && b31.aNote == Views.EmptyPlace, b31.toString)
        assertEquals(moved, Right(()))
        val b31After = after.find(_.id == b31.id).get
        val c21After = after.find(_.id == c21.id).get
        assertEquals(b31After.a, c21.b)
        assert(c21After.bOpen && c21After.bOpenSet, "the place left in C is empty, not a bye")
        assertNotEquals(c21After.status, "Bye")
        assert(log.exists(_.contains("(Flight C → Flight B)")), log.toString)
    }

  test("a locked draw with results cannot be unlocked"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        _ <- win(draws, locked.matches.find(_.status == "Ready").get)
        r <- draws.unlock(ev("MS"))
      yield assert(r.left.exists(_.contains("cannot be unlocked")))
    }

  /** A flight match with one known player and one place still waiting ("Loser of R1-4"): plays round-1
    * matches one by one until there is one. Returns the match and the waiting side.
    */
  private def halfKnown(draws: DrawService, eventId: Long): IO[(MatchView, Side)] =
    def waiting(m: MatchView): Option[Side] =
      if m.status != "Waiting" then None
      else if m.a.isEmpty && m.aNote != "Bye" && m.aFrom.nonEmpty && m.b.isDefined then Some(Side.A)
      else if m.b.isEmpty && m.bNote != "Bye" && m.bFrom.nonEmpty && m.a.isDefined then Some(Side.B)
      else None
    def loop: IO[(MatchView, Side)] =
      draws.eventDraw(eventId).map(_.get.matches).flatMap { ms =>
        ms.filter(_.stage != "R1").flatMap(m => waiting(m).map(m -> _)).headOption match
          case Some(found) => IO.pure(found)
          case None =>
            ms.find(m => m.stage == "R1" && m.status == "Ready") match
              case Some(m) => win(draws, m) *> loop
              case None    => IO.raiseError(new AssertionError("no half-known match found"))
      }
    loop

  test("a player waiting for an unknown opponent can get a bye, the bye undone, or someone moved in"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        _ <- draws.lock(ev("MS"))
        (m, open) <- halfKnown(draws, ev("MS"))
        from = if open == Side.A then m.aFrom else m.bFrom
        noReason <- draws.giveBye(m.id, open, "")
        bye <- draws.giveBye(m.id, open, "Opponent's match is running very late").map(_.toOption.get)
        undone <- draws.restoreSide(m.id, open, "Changed our mind").map(_.toOption.get)
        again <- draws.restoreSide(m.id, open, "Twice")
        all <- draws.eventDraw(ev("MS")).map(_.get.matches)
        donor = all
          .find(d => d.id != m.id && d.status == "Ready" && d.stage != "R1")
          .orElse(
            all.find(d => d.id != m.id && d.status == "Ready")
          )
          .get
        moved <- draws.swap(m.id, open, donor.id, Side.B, "Even out the waiting times")
        after <- draws.eventDraw(ev("MS")).map(_.get.matches)
        log <- draws.changes(tid).map(_.get.map(_.what))
      yield
        assert(noReason.isLeft)
        assertEquals(bye.status, "Bye")
        assert(if open == Side.A then bye.aByeSet else bye.bByeSet)
        assertEquals(undone.status, "Waiting")
        assertEquals(if open == Side.A then undone.aNote else undone.bNote, from)
        assert(again.isLeft, "nothing left to undo")
        assertEquals(moved, Right(()))
        val here = after.find(_.id == m.id).get
        assertEquals(here.status, "Ready")
        assertEquals((if open == Side.A then here.a else here.b).map(_.entryId), donor.b.map(_.entryId))
        assert(log.exists(_.contains("given a bye")), log.toString)
        assert(log.exists(_.contains("bye undone")), log.toString)
    }

  test("a saved seeding order survives a re-import; a new entry goes at the bottom"):
    withXa { xa =>
      val draws = DrawService(xa)
      // The test file plus one new Men's Open Singles registration.
      val lines = csv.linesIterator.toList
      val singles =
        lines.drop(1).find(l => !l.contains("\"") && l.split(",", -1)(14) == "Yes").get.split(",", -1)
      val newcomer = singles
        .updated(0, "2026-04-30 10:00:00")
        .updated(1, "Newcomer")
        .updated(2, "Player")
        .updated(3, "newcomer@example.com")
      val updated = (lines :+ newcomer.mkString(",")).mkString("\n")
      for
        (tid, ev) <- setup(xa)
        before <- draws.eventDraw(ev("MS")).map(_.get)
        custom = before.entries.map(_.id).reverse // the admin's own order
        _ <- draws.saveSeeding(ev("MS"), custom, Set.empty).map(r => assert(r.isRight, r.toString))
        _ <- ImportService(xa).importCsv(tid, "updated.csv", updated).map(r => assert(r.isRight, r.toString))
        after <- draws.eventDraw(ev("MS")).map(_.get)
      yield
        assertEquals(after.entries.size, before.entries.size + 1)
        assertEquals(after.entries.dropRight(1).map(_.id), custom, "the saved order is kept")
        assert(after.entries.last.names.contains("Newcomer"), after.entries.last.toString)
        assertEquals(after.entries.map(_.seed), (1 to after.entries.size).toList)
    }

  test("round-1 preview shows the bye on whichever line it is (Excel order: match 8 is bye v seed 2)"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        d <- draws.eventDraw(ev("MS")).map(_.get) // 13 players: byes for seeds 1, 2 and 3
      yield
        val last = d.preview.last
        assertEquals(last.label, "Match 8")
        assertEquals(last.a, Some("Bye"))
        assert(last.b.exists(_ != "Bye"), last.toString)
        assertEquals(d.preview.count(p => p.a.contains("Bye") || p.b.contains("Bye")), 3)
    }

  test("every event has a scoring format: juniors' flights to 15, round robins 1 game to 30, editable"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        ms <- draws.eventDraw(ev("MS")).map(_.get)
        bs13 <- draws.eventDraw(ev("BS13")).map(_.get)
        // MS has 13 entries, so it plays flights: the format box sets the flights format.
        changed <- draws.setFormat(ev("MS"), ScoreFormat(1, 21, extension = true)).map(_.toOption.get)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        first = locked.matches.find(m => m.stage == "R1" && m.status == "Ready").get
        bestOf3 <- draws.result(first.id, List((21, 10), (21, 12)))
        oneGame <- draws.result(first.id, List((21, 10)))
      yield
        assertEquals(
          (ms.flightFormat.points, ms.roundRobinFormat.description),
          (21, "1 game · 30 points · no extension")
        )
        assertEquals(bs13.flightFormat.description, "Best of 3 · 15 points · win by 2, max 21")
        assertEquals(changed.flightFormat.games, 1)
        assertEquals(changed.roundRobinFormat.points, 30, "the round-robin format is untouched")
        assert(bestOf3.isLeft, "a one-game event refuses two games")
        assert(oneGame.isRight, oneGame.toString)
        assertEquals(first.format.games, 1)
    }

  test("round robins: players are never swapped or replaced in one match; a walkover still works"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (_, ev) <- setup(xa)
        locked <- draws.lock(ev("WS")).map(_.toOption.get)
        rr = locked.matches.filter(m => m.stage == "RR" && m.status == "Ready")
        (m1, m2) = (rr(0), rr(1))
        swap <- draws.swap(m1.id, Side.A, m2.id, Side.A, "Try a swap")
        replace <- draws.replace(m1.id, Side.A, m2.a.get.entryId, "Try a replace")
        walkover <- draws.walkover(m1.id, Side.B, "Injured")
      yield
        assert(swap.left.exists(_.contains("every player plays everyone once")), swap.toString)
        assert(replace.left.exists(_.contains("every player plays everyone once")), replace.toString)
        assert(walkover.isRight, walkover.toString)
    }

  test("undo a result: back to not played; a later match that was played is reset for replay"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        r1 = locked.matches.filter(m => m.stage == "R1" && m.status == "Ready")
        _ <- r1.foldLeft(IO.unit)((acc, m) => acc *> win(draws, m).void)
        after1 <- draws.eventDraw(ev("MS")).map(_.get.matches)
        a2 = after1.find(m => m.stage == "A" && m.round == 2 && m.status == "Ready").get
        _ <- win(draws, a2)
        // Undo a played round-1 match that fed this A2 match (one side may have come through a bye).
        a2Players = a2.entryIds
        feeder = r1.find(m => m.entryIds.exists(a2Players)).get
        preview <- draws.previewUndo(feeder.id).map(_.toOption.get)
        noReason <- draws.undoResult(feeder.id, " ")
        undone <- draws.undoResult(feeder.id, "Scores entered on the wrong card").map(_.toOption.get)
        after2 <- draws.eventDraw(ev("MS")).map(_.get.matches)
        again <- draws.undoResult(feeder.id, "Twice")
        log <- draws.changes(tid).map(_.get.map(_.what))
      yield
        assert(preview.head.startsWith("Undoing it changes these matches"), preview.toString)
        assert(preview.exists(_.contains(a2.code)), preview.toString)
        assert(noReason.isLeft)
        assertEquals(undone.status, "Ready")
        assertEquals(undone.games, Nil)
        val a2now = after2.find(_.id == a2.id).get
        assert(a2now.needsReplay || a2now.status == "Waiting", a2now.toString)
        assert(again.isLeft, "nothing left to undo")
        assert(log.exists(_.contains("result undone")), log.toString)
    }

  test("a replacement from the wait list can be undone: the original player is back"):
    withXa { xa =>
      val draws = DrawService(xa)
      val imports = ImportService(xa)
      for
        (tid, ev) <- setup(xa)
        _ <- TournamentService(xa).events(tid) // MS has 13 players; lower the limit to make a wait list
        _ <- EventService(xa, imports, IO.pure(LocalDate.of(2026, 5, 1)))
          .update(ev("MS"), EventChange(12, None))
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        entries <- imports.entries(tid).map(_.get.find(_.code == "MS").get.entries)
        waiting = entries.find(_.waitList).get
        m = locked.matches.find(m => m.stage == "R1" && m.status == "Ready").get
        original = m.a.get
        replaced <- draws.replace(m.id, Side.A, waiting.row.id, "Injured").map(_.toOption.get)
        back <- draws.restoreOriginal(m.id, Side.A, "Wrong player marked injured").map(_.toOption.get)
        twice <- draws.restoreOriginal(m.id, Side.A, "Again")
        entries2 <- imports.entries(tid).map(_.get.find(_.code == "MS").get.entries)
      yield
        assertEquals(replaced.aReplaced, Some(original.names))
        assertEquals(back.a.map(_.entryId), Some(original.entryId))
        assertEquals(back.aReplaced, None)
        assert(twice.isLeft)
        assert(entries2.find(_.row.id == original.entryId).exists(v => !v.row.withdrawn))
        assert(
          entries2.find(_.row.id == waiting.row.id).exists(_.waitList),
          "the replacement is back on the wait list"
        )
    }

  test("round robin: a withdrawn player can be brought back, with walkovers against them undone"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("WS")).map(_.toOption.get)
        m = locked.matches.find(m => m.stage == "RR" && m.status == "Ready").get
        player = m.a.get
        _ <- draws.walkover(m.id, Side.B, "Did not show")
        _ <- draws.withdraw(player.entryId, "Left early")
        out <- draws.eventDraw(ev("WS")).map(_.get)
        back <- draws.restoreEntry(player.entryId, "Withdrawn by mistake", undoWalkovers = true)
        in <- draws.eventDraw(ev("WS")).map(_.get)
        notOut <- draws.restoreEntry(player.entryId, "Again", undoWalkovers = false)
        ms <- draws.lock(ev("MS")).map(_.toOption.get)
        flights <- draws.restoreEntry(
          ms.matches.find(_.a.isDefined).get.a.get.entryId,
          "x",
          undoWalkovers = false
        )
      yield
        assert(!out.standings.exists(_.entry.entryId == player.entryId), "withdrawn: not ranked")
        assertEquals(back, Right(()))
        assert(in.standings.exists(_.entry.entryId == player.entryId), "back in the standings")
        assertEquals(in.matches.find(_.id == m.id).get.status, "Ready", "the walkover was undone")
        assert(notOut.isLeft, "not withdrawn any more")
        assert(flights.left.exists(_.contains("for round robins")), flights.toString)
    }

  test("courts: not in action, call to a chosen court, move a match to another court"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        _ <- draws.lock(ev("MS"))
        desk <- draws.desk(tid).map(_.get)
        first = desk.queue.head.matchView
        second = desk.queue(1).matchView
        _ <- draws.call(first.id, 1)
        offBusy <- draws.setCourtOff(tid, 1, off = true)
        off2 <- draws.setCourtOff(tid, 2, off = true).map(_.toOption.get)
        toOff <- draws.call(second.id, 2)
        moveToOff <- draws.moveCourt(first.id, 2)
        moved <- draws.moveCourt(first.id, 4)
        notOnCourt <- draws.moveCourt(second.id, 5)
        after <- draws.desk(tid).map(_.get)
        back <- draws.setCourtOff(tid, 2, off = false).map(_.toOption.get)
      yield
        assert(offBusy.left.exists(_.contains("Move the match")), offBusy.toString)
        assert(off2.courts.find(_.court == 2).exists(_.off))
        assert(toOff.left.exists(_.contains("not in action")), toOff.toString)
        assert(moveToOff.left.exists(_.contains("not in action")), moveToOff.toString)
        assertEquals(moved.map(_.court), Right(Some(4)))
        assert(notOnCourt.isLeft)
        assertEquals(after.courts.find(_.court == 4).flatMap(_.current).map(_.id), Some(first.id))
        assertEquals(after.courts.find(_.court == 1).flatMap(_.current), None)
        assert(!back.courts.find(_.court == 2).exists(_.off))
    }

  test("recall: a match on court goes back to the queue and frees its court; played or uncalled ones can't"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        _ <- draws.lock(ev("MS"))
        desk <- draws.desk(tid).map(_.get)
        first = desk.queue.head.matchView
        second = desk.queue(1).matchView
        third = desk.queue(2).matchView
        _ <- draws.call(first.id, 2)
        recalled <- draws.uncall(first.id)
        after <- draws.desk(tid).map(_.get)
        notCalled <- draws.uncall(second.id)
        _ <- draws.call(third.id, 3)
        _ <- win(draws, third)
        played <- draws.uncall(third.id)
        again <- draws.call(first.id, 1)
        log <- draws.changes(tid).map(_.get)
      yield
        assertEquals(recalled.map(_.status), Right("Ready"))
        assertEquals(recalled.map(_.court), Right(None))
        assertEquals(after.courts.find(_.court == 2).flatMap(_.current), None, "court 2 is free")
        assert(after.queue.exists(_.matchView.id == first.id), "back in the queue")
        assert(notCalled.left.exists(_.contains("not on a court")), notCalled.toString)
        assert(played.left.exists(_.contains("played")), played.toString)
        assertEquals(again.map(_.court), Right(Some(1)), "can be called again")
        assert(log.exists(c => c.why == "Recalled" && c.what.contains("recalled from court 2")), log.toString)
    }

  test("rest time: a player who just played can't be called until rested or marked ready now"):
    withXa { xa =>
      val draws = DrawService(xa)
      for
        (tid, ev) <- setup(xa)
        locked <- draws.lock(ev("MS")).map(_.toOption.get)
        _ <- locked.matches
          .filter(m => m.stage == "R1" && m.status == "Ready")
          .foldLeft(IO.unit)((a, m) => a *> win(draws, m).void)
        desk <- draws.desk(tid).map(_.get)
        q = desk.queue.find(_.resting.nonEmpty).get
        rester = q.resting.head
        finished = desk.recent.filter(_.entryIds.exists(q.matchView.entryIds)).flatMap(_.finishedAt).max
        blocked <- draws.call(q.matchView.id, 1)
        now <- IO.realTimeInstant
        later <- draws.adjustRest(tid, rester.playerId, readyNow = false, 30).map(_.toOption.get)
        sooner <- draws.adjustRest(tid, rester.playerId, readyNow = false, 2).map(_.toOption.get)
        tooLong <- draws.adjustRest(tid, rester.playerId, readyNow = false, 121)
        _ <- q.resting.traverse_(r => draws.adjustRest(tid, r.playerId, readyNow = true, 10))
        called <- draws.call(q.matchView.id, 1)
        _ <- draws.setDeskSettings(tid, 0, 20, 45)
        settings <- draws.desk(tid).map(_.get)
      yield
        assertEquals(desk.restAdultMinutes, 10)
        // Open event: 10 minutes after their match finished.
        assertEquals(rester.readyAt.getEpochSecond / 60, finished.plusSeconds(600).getEpochSecond / 60)
        assert(
          desk.queue.indexWhere(_.resting.nonEmpty) > desk.queue.indexWhere(_.resting.isEmpty),
          "ready matches first"
        )
        assert(blocked.left.exists(_.contains("Still resting")), blocked.toString)
        // "Ready in N min" counts from now: it can lengthen (30) or shorten (2) the 10-minute rest.
        def readyIn(d: DeskView) = d.queue.flatMap(_.resting).find(_.playerId == rester.playerId).get.readyAt
        assert(math.abs(readyIn(later).getEpochSecond - now.plusSeconds(30 * 60).getEpochSecond) < 20)
        assert(math.abs(readyIn(sooner).getEpochSecond - now.plusSeconds(2 * 60).getEpochSecond) < 20)
        assert(readyIn(sooner).isBefore(rester.readyAt), "shorter than the normal rest")
        assert(tooLong.isLeft)
        assertEquals(called.map(_.status), Right("OnCourt"))
        assertEquals((settings.restAdultMinutes, settings.announceSeconds), (0, 45))
        assert(settings.queue.forall(_.resting.isEmpty), "no adult rest any more")
    }

  test("up next is today's matches: a later day's event waits (still callable from the desk)"):
    withXa { xa =>
      val start = LocalDate.now().plusDays(10) // before the tournament: the first day is "today"
      val tournaments = TournamentService(xa)
      val imports = ImportService(xa)
      val draws = DrawService(xa)
      val events = EventService(xa, imports, IO.pure(start.minusDays(5)))
      for
        tid <- tournaments
          .create(NewTournament("Three days", start, start.plusDays(2)))
          .map(_.toOption.get.id)
        _ <- imports.importCsv(tid, "test.csv", csv)
        page <- events.page(tid).map(_.get)
        ms = page.events.find(_.event.code == "MS").get.event
        _ <- events
          .update(ms.id, EventChange(ms.maxEntries, Some(start.plusDays(1))))
          .map(r => assert(r.isRight, r.toString))
        other = page.events
          .find(e => e.event.code != "MS" && e.entries >= 2)
          .get
          .event // no day: the first day
        _ <- draws.lock(ms.id).map(r => assert(r.isRight, r.toString))
        _ <- draws.lock(other.id).map(r => assert(r.isRight, r.toString))
        desk <- draws.desk(tid).map(_.get)
        snapshot <- SnapshotService(tournaments, imports, draws).build(tid).map(_.get)
      yield
        val (later, now) = desk.queue.partition(_.later)
        assert(now.nonEmpty && later.nonEmpty, desk.queue.size.toString)
        assert(now.forall(_.matchView.eventId == other.id))
        assert(later.forall(_.matchView.eventId == ms.id))
        assertEquals(
          desk.queue.map(_.later),
          now.map(_ => false) ++ later.map(_ => true),
          "later days come last"
        )
        val upNext = snapshot.hcursor.downField("upNext").focus.flatMap(_.asArray).get
        assert(upNext.nonEmpty)
        assert(upNext.forall(_.hcursor.get[String]("event").toOption.exists(_ != "MS")), upNext.toString)
    }
