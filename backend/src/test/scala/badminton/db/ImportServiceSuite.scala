package badminton.db

import badminton.domain.NewTournament
import badminton.service.{ImportService, TournamentService}
import doobie.implicits.*

import java.time.LocalDate

class ImportServiceSuite extends PostgresSuite:
  private val csv = scala.io.Source.fromResource("registrations-test.csv").mkString

  private def newTournament(svc: TournamentService) =
    svc.create(NewTournament("Import test", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)

  test("importing the test file creates entries and hides only the must-fix ones"):
    withXa { xa =>
      val imports = ImportService(xa)
      for
        tid <- newTournament(TournamentService(xa))
        view <- imports.importCsv(tid, "test.csv", csv).map(_.toOption.get)
        events <- imports.entries(tid).map(_.get)
      yield
        assertEquals(view.summary.map(_.registrations), Some(96))
        assertEquals(view.hidden, 3)
        val ms = events.find(_.code == "MS").get
        assertEquals(ms.entries.size, 13)
        assert(ms.entries.forall(!_.waitList), "13 players is well under the 64 limit")
        assertEquals(events.find(_.code == "XD").get.entries.count(_.row.hidden), 1)
    }

  test("decisions are applied, survive a re-import and can be undone"):
    withXa { xa =>
      val imports = ImportService(xa)
      for
        tid <- newTournament(TournamentService(xa))
        _ <- imports.importCsv(tid, "test.csv", csv)
        moved <- imports.decide(tid, "age:BS13:noah garcia", "move:BS17").map(_.toOption.get)
        again <- imports.importCsv(tid, "newer.csv", csv).map(_.toOption.get)
        events <- imports.entries(tid).map(_.get)
        undone <- imports.undo(tid, "age:BS13:noah garcia").map(_.toOption.get)
      yield
        assertEquals(moved.hidden, 2)
        assertEquals(again.hidden, 2)
        assertEquals(again.summary.map(_.fileName), Some("newer.csv"))
        assert(events.find(_.code == "BS17").get.entries.exists(_.row.names == "Noah Garcia"))
        assertEquals(undone.hidden, 3)
    }

  test("an action that is not offered is refused"):
    withXa { xa =>
      val imports = ImportService(xa)
      for
        tid <- newTournament(TournamentService(xa))
        _ <- imports.importCsv(tid, "test.csv", csv)
        r <- imports.decide(tid, "age:BS13:noah garcia", "move:MS")
      yield assert(r.isLeft)
    }

  test("events with a locked draw keep their entries when the file is re-imported"):
    withXa { xa =>
      val imports = ImportService(xa)
      for
        tid <- newTournament(TournamentService(xa))
        _ <- imports.importCsv(tid, "test.csv", csv)
        _ <-
          sql"UPDATE events SET draw_locked_at = now() WHERE tournament_id = $tid AND code = 'MS'".update.run
            .transact(xa)
        _ <- imports.decide(tid, "singles:luis singh", "remove:MS")
        events <- imports.entries(tid).map(_.get)
      yield assert(
        events.find(_.code == "MS").get.entries.exists(_.row.names == "Luis Singh"),
        "the locked MS draw must not change"
      )
    }

  test("a file without name columns is rejected with a readable message"):
    withXa { xa =>
      for
        tid <- newTournament(TournamentService(xa))
        r <- ImportService(xa).importCsv(tid, "bad.csv", "foo,bar\n1,2\n")
      yield assert(r.left.exists(_.contains("first-name")))
    }
