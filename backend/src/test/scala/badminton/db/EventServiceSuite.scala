package badminton.db

import badminton.domain.{Discipline, Gender, NewTournament}
import badminton.service.*
import cats.effect.IO
import doobie.implicits.*

import java.time.LocalDate

class EventServiceSuite extends PostgresSuite:
  private val start = LocalDate.of(2026, 5, 16)
  private val end = start.plusDays(1)
  private val before = IO.pure(start.minusDays(3))
  private val csv = scala.io.Source.fromResource("registrations-test.csv").mkString

  private def setup(xa: doobie.Transactor[IO], today: IO[LocalDate] = before) =
    val imports = ImportService(xa)
    TournamentService(xa)
      .create(NewTournament("Two days", start, end, ""))
      .map(_.toOption.get.id)
      .map(tid => (tid, imports, EventService(xa, imports, today)))

  private val masters =
    CustomEvent(
      "Masters 60+ Men's Singles",
      Discipline.Singles,
      Some(Gender.Male),
      Some(60),
      None,
      16,
      Some(end)
    )

  test("a new tournament offers the 20 standard events; removing and adding back works"):
    withXa { xa =>
      for
        (tid, _, events) <- setup(xa)
        page <- events.page(tid).map(_.get)
        ms = page.events.find(_.event.code == "MS").get
        removed <- events.remove(ms.event.id, confirm = false).map(_.toOption.get)
        added <- events.addStandard(tid, "MS").map(_.toOption.get)
        again <- events.addStandard(tid, "MS")
      yield
        assert(page.editable)
        assertEquals(page.events.size, 20)
        assertEquals(page.available, Nil)
        assertEquals(removed.events.size, 19)
        assertEquals(removed.available.map(_.code), List("MS"))
        assertEquals(added.events.size, 20)
        assert(again.isLeft)
    }

  test("custom events get the next C code, are validated and keep their day and age rule"):
    withXa { xa =>
      for
        (tid, _, events) <- setup(xa)
        page <- events.addCustom(tid, masters).map(_.toOption.get)
        dup <- events.addCustom(tid, masters)
        mixedGender <- events.addCustom(tid, masters.copy(name = "X", discipline = Discipline.Mixed))
        outside <- events.addCustom(tid, masters.copy(name = "Y", playDate = Some(end.plusDays(1))))
        badAges <- events.addCustom(tid, masters.copy(name = "Z", minAge = Some(20), underAge = Some(15)))
      yield
        val c = page.events.find(_.event.custom).get.event
        assertEquals(c.code, "C1")
        assertEquals(c.playDate, Some(end))
        assertEquals(c.minAge, Some(60))
        assert(dup.isLeft, "duplicate name")
        assert(mixedGender.isLeft, "mixed has no gender")
        assert(outside.isLeft, "day outside the tournament")
        assert(badAges.isLeft, "min age above under age")
    }

  test("a custom singles or doubles event can be open to both genders; boys and girls enter without a flag"):
    withXa { xa =>
      val form =
        """First Name,Last Name,Gender,Date of Birth,Club,Skill Level,U13 Singles,U13 Doubles,U13 Doubles Partner Name
          |Ava,Li,Female,2015-03-01,CBA,B,Yes,Yes,Ben Wu
          |Ben,Wu,Male,2015-06-01,CBA,B,Yes,Yes,Ava Li
          |""".stripMargin
      val both = CustomEvent("U13 Singles", Discipline.Singles, None, None, Some(13), 64, None)
      for
        (tid, imports, events) <- setup(xa)
        singles <- events.addCustom(tid, both)
        doubles <- events.addCustom(
          tid,
          both.copy(name = "U13 Doubles", discipline = Discipline.Doubles, maxEntries = 32)
        )
        view <- imports.importCsv(tid, "u13.csv", form).map(_.toOption.get)
        entries <- imports.entries(tid).map(_.get)
      yield
        assert(singles.isRight, singles.toString)
        assert(doubles.isRight, doubles.toString)
        assertEquals(
          doubles.toOption.get.events.find(_.event.name == "U13 Doubles").map(_.event.gender),
          Some(None),
          "no gender = both"
        )
        assert(
          !view.issues.exists(_.kind == "Entered an event for the other gender"),
          view.issues.map(_.kind).toString
        )
        val bySingles = entries.find(_.name == "U13 Singles").get.entries.filterNot(_.row.hidden)
        val byDoubles = entries.find(_.name == "U13 Doubles").get.entries.filterNot(_.row.hidden)
        assertEquals(bySingles.size, 2, "a girl and a boy in one singles event")
        assertEquals(byDoubles.size, 1, "a boy + girl pair")
    }

  test("events with entries need confirmation to remove; changing the limit and day is saved"):
    withXa { xa =>
      for
        (tid, imports, events) <- setup(xa)
        _ <- imports.importCsv(tid, "test.csv", csv)
        page <- events.page(tid).map(_.get)
        ms = page.events.find(_.event.code == "MS").get
        refused <- events.remove(ms.event.id, confirm = false)
        changed <- events.update(ms.event.id, EventChange(8, Some(end))).map(_.toOption.get)
        entries <- imports.entries(tid).map(_.get)
        removed <- events.remove(ms.event.id, confirm = true).map(_.toOption.get)
      yield
        assert(ms.entries > 0)
        assert(refused.left.exists(_.contains("confirm")), refused.toString)
        val after = changed.events.find(_.event.code == "MS").get.event
        assertEquals(after.maxEntries, 8)
        assertEquals(after.playDate, Some(end))
        assertEquals(entries.find(_.code == "MS").get.entries.count(_.waitList), ms.entries - 8)
        assert(!removed.events.exists(_.event.code == "MS"))
    }

  test("from the start date the event list is locked"):
    withXa { xa =>
      for
        (tid, _, events) <- setup(xa, today = IO.pure(start))
        page <- events.page(tid).map(_.get)
        add <- events.addCustom(tid, masters)
        upd <- events.update(page.events.head.event.id, EventChange(10, None))
      yield
        assert(!page.editable)
        assert(add.left.exists(_.contains("started")), add.toString)
        assert(upd.isLeft)
    }

  test("the check-in list shows each day's players, alphabetical by last name"):
    withXa { xa =>
      for
        (tid, imports, events) <- setup(xa)
        _ <- imports.importCsv(tid, "test.csv", csv)
        page <- events.page(tid).map(_.get)
        ms = page.events.find(_.event.code == "MS").get
        _ <- events.update(ms.event.id, EventChange(ms.event.maxEntries, Some(end)))
        day1 <- events.checkIn(tid, Some(start)).map(_.get)
        day2 <- events.checkIn(tid, Some(end)).map(_.get)
      yield
        assertEquals(day1.days, List(start, end))
        assert(day2.players.nonEmpty)
        assert(day2.players.forall(_.events == List("Open Men's Singles")), day2.players.toString)
        assert(day1.players.forall(!_.events.contains("Open Men's Singles")))
        val lasts = day1.players.map(_.name.split(" ").last.toLowerCase)
        assertEquals(lasts, lasts.sorted)
    }

  test("deleting a tournament removes everything in it, including draws and results"):
    withXa { xa =>
      val tournaments = TournamentService(xa)
      for
        (tid, imports, _) <- setup(xa)
        _ <- imports.importCsv(tid, "test.csv", csv)
        draws = DrawService(xa)
        events <- tournaments.events(tid).map(_.get)
        _ <- draws.lock(events.find(_.code == "MS").get.id)
        deleted <- tournaments.delete(tid)
        again <- tournaments.delete(tid)
        gone <- tournaments.get(tid)
        left <- sql"SELECT count(*)::int FROM players WHERE tournament_id = $tid"
          .query[Int]
          .unique
          .transact(xa)
      yield
        assert(deleted)
        assert(!again)
        assertEquals(gone, None)
        assertEquals(left, 0)
    }

  test("changing the dates re-checks ages straight away"):
    withXa { xa =>
      val imports = ImportService(xa)
      val tournaments = TournamentService(xa, imports.refresh)
      for
        tid <- tournaments.create(NewTournament("Dates", start, start, "")).map(_.toOption.get.id)
        _ <- imports.importCsv(tid, "test.csv", csv)
        before <- imports.view(tid).map(_.get.issues.map(_.key).toSet)
        // Ten years later every U13 player is too old.
        later = start.plusYears(10)
        _ <- tournaments.update(tid, NewTournament("Dates", later, later, ""))
        after <- imports.view(tid).map(_.get.issues.map(_.key).toSet)
      yield
        val newAgeIssues = (after -- before).filter(_.startsWith("age:"))
        assert(newAgeIssues.nonEmpty, s"expected new age issues, got ${after -- before}")
    }

  test("the minimum matches promised is saved, kept by edits that leave it out, and can be cleared"):
    withXa { xa =>
      val tournaments = TournamentService(xa)
      for
        tid <- tournaments
          .create(NewTournament("Promise", start, start, "", Some(Some(3))))
          .map(_.toOption.get.id)
        created <- tournaments.get(tid)
        // The Publish page edits the details without the minimum: it stays.
        _ <- tournaments.update(tid, NewTournament("Promise (renamed)", start, start, ""))
        kept <- tournaments.get(tid)
        _ <- tournaments.update(tid, NewTournament("Promise", start, start, "", Some(None)))
        cleared <- tournaments.get(tid)
        tooMany <- tournaments.update(tid, NewTournament("Promise", start, start, "", Some(Some(11))))
        zero <- tournaments.update(tid, NewTournament("Promise", start, start, "", Some(Some(0))))
      yield
        assertEquals(created.flatMap(_.minMatches), Some(3))
        assertEquals(kept.map(t => (t.name, t.minMatches)), Some(("Promise (renamed)", Some(3))))
        assertEquals(cleared.flatMap(_.minMatches), None)
        assert(tooMany.isLeft && zero.isLeft)
    }
