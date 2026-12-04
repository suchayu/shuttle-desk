package badminton.db

import badminton.domain.*
import doobie.implicits.*

import java.time.LocalDate

class TournamentRepoSuite extends PostgresSuite:

  test("creating a tournament stores it with all 20 events"):
    withXa { xa =>
      for
        t <- TournamentRepo.create(NewTournament("Charity 2026", LocalDate.of(2026, 5, 16))).transact(xa)
        events <- TournamentRepo.events(t.id).transact(xa)
        found <- TournamentRepo.find(t.id).transact(xa)
      yield
        assertEquals(found, Some(t))
        assertEquals(events.map(_.code), EventCatalog.all.map(_.code))
        assertEquals(events.find(_.code == "XD").flatMap(_.gender), None)
        assertEquals(events.find(_.code == "MS").map(_.maxEntries), Some(64))
    }

  test("a missing tournament is not found and has no events"):
    withXa { xa =>
      for
        found <- TournamentRepo.find(999_999L).transact(xa)
        events <- TournamentRepo.events(999_999L).transact(xa)
      yield
        assertEquals(found, None)
        assertEquals(events, Nil)
    }

  test("the database rejects a blank tournament name"):
    withXa { xa =>
      sql"INSERT INTO tournaments (name, start_date, end_date) VALUES ('  ', '2026-05-16', '2026-05-16')".update.run
        .transact(xa)
        .attempt
        .map(result => assert(result.isLeft, "expected the CHECK constraint to reject the row"))
    }
