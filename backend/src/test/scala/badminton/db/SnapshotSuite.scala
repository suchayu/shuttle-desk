package badminton.db

import badminton.domain.NewTournament
import badminton.importer.FormMapping
import badminton.service.*
import cats.effect.IO

import java.nio.file.{Files, Path}
import java.time.LocalDate
import scala.concurrent.duration.*

class SnapshotSuite extends PostgresSuite:
  private val csv = scala.io.Source.fromResource("registrations-test.csv").mkString
  private val regs = FormMapping.parse(csv).toOption.get.registrations

  private def services(xa: doobie.Transactor[IO]) =
    val t = TournamentService(xa)
    val i = ImportService(xa)
    val d = DrawService(xa)
    (t, i, d, SnapshotService(t, i, d))

  test("the public data file never contains private data"):
    withXa { xa =>
      val (t, i, d, snapshots) = services(xa)
      for
        tid <- t.create(NewTournament("Privacy", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        _ <- i.importCsv(tid, "test.csv", csv)
        events <- t.events(tid).map(_.get)
        _ <- d.lock(events.find(_.code == "MS").get.id)
        _ <- d.lock(events.find(_.code == "WS").get.id)
        json <- snapshots.build(tid).map(_.get.noSpaces)
      yield
        val lower = json.toLowerCase
        regs.foreach { r =>
          if r.email.nonEmpty then
            assert(!lower.contains(r.email.toLowerCase), s"email of ${r.fullName} leaked")
          if r.phone.nonEmpty then assert(!json.contains(r.phone), s"phone of ${r.fullName} leaked")
          r.dob.foreach(d => assert(!json.contains(d.toString), s"birth date of ${r.fullName} leaked"))
        }
        // No private field names anywhere (the word "Bye" as a match note is public and fine).
        List(
          "email",
          "phone",
          "dob",
          "dateofbirth",
          "seed",
          "level",
          "levelpoints",
          "teamlevel",
          "address",
          "bye",
          "clubraw",
          "submittedat"
        ).foreach { k =>
          assert(!lower.contains(s"\"$k\":"), s"field \"$k\" must not be published")
        }
        assert(json.contains("Rahul") || json.contains("\"names\""), "names are published")
        // Places still to be decided are blank, not "Winner of R1-3" / "Loser of A2-1".
        assert(
          !json.contains("Winner of") && !json.contains("Loser of"),
          "draw sources must not be published"
        )
    }

  test("hidden and withdrawn entries are not published"):
    withXa { xa =>
      val (t, i, _, snapshots) = services(xa)
      for
        tid <- t.create(NewTournament("Hidden", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        _ <- i.importCsv(tid, "test.csv", csv)
        json <- snapshots.build(tid).map(_.get.noSpaces)
      yield assert(!json.contains("Noah Garcia"), "Noah Garcia's U13 entry is hidden until fixed")
    }

  test("publishing writes the data file and pushes to the git remote; batching waits for the delay"):
    withXa { xa =>
      val (t, i, _, snapshots) = services(xa)
      val remote = Files.createTempDirectory("site-remote")
      val work = Files.createTempDirectory("site-work")
      def git(dir: Path, args: String*) =
        val p = new ProcessBuilder(("git" :: "-C" :: dir.toString :: args.toList)*)
          .redirectErrorStream(true)
          .start()
        p.getInputStream.readAllBytes(); p.waitFor()
      for
        _ <- IO.blocking {
          git(remote, "init", "--bare", "-q")
          git(work, "init", "-q")
          git(work, "config", "user.email", "test@example.com")
          git(work, "config", "user.name", "Test")
          git(work, "remote", "add", "origin", remote.toString)
        }
        tid <- t.create(NewTournament("Publish", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        _ <- i.importCsv(tid, "test.csv", csv)
        publisher <- PublishService.create(xa, snapshots, PublishConfig(work, git = true, delay = 1.hour))
        _ <- t.setShowOnWebsite(tid, true)
        _ <- publisher.markChanged // the HTTP layer does this after every change
        _ <- publisher.tick // a change was just made, but the batching delay has not passed
        early <- publisher.status
        now <- publisher.publishNow
        log = IO.blocking {
          val p = new ProcessBuilder("git", "-C", remote.toString, "log", "--oneline")
            .redirectErrorStream(true)
            .start()
          new String(p.getInputStream.readAllBytes()).trim
        }
        remoteLog <- log
        pushed = IO.blocking {
          val p = new ProcessBuilder("git", "-C", remote.toString, "log", "--all", "--format=%H")
            .redirectErrorStream(true)
            .start()
          new String(p.getInputStream.readAllBytes()).trim
        }
        first <- pushed
        again <- publisher.publishNow // nothing changed: no new commit, no push, no website build
        second <- pushed
        _ <- t.update(tid, NewTournament("Publish (renamed)", LocalDate.of(2026, 5, 16)))
        _ <- publisher.publishNow
        third <- pushed
      yield
        assertEquals(second, first, "an unchanged publish must not push")
        assertEquals(again.lastError, None)
        assertNotEquals(third, first, "a real change is pushed")
        assert(early.pendingChanges, "should still be waiting to batch")
        assertEquals(early.lastPublishedAt, None)
        assert(Files.exists(work.resolve("data").resolve("tournaments.json")))
        assert(Files.exists(work.resolve("data").resolve("t").resolve(s"$tid.json")))
        assertEquals(now.pendingPush, false, now.lastError.toString)
        assert(remoteLog.contains("Publish results"), remoteLog)
    }

  test("a busy desk still publishes on time: later changes don't restart the batching delay"):
    withXa { xa =>
      val (t, _, _, snapshots) = services(xa)
      val work = Files.createTempDirectory("site-busy")
      for
        tid <- t.create(NewTournament("Busy", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        publisher <- PublishService.create(xa, snapshots, PublishConfig(work, git = false, delay = 2.seconds))
        _ <- t.setShowOnWebsite(tid, true)
        _ <- publisher.markChanged
        _ <- IO.sleep(1300.millis)
        _ <- publisher.markChanged // another result 1.3 s later joins the same batch
        _ <- IO.sleep(1000.millis)
        _ <- publisher.tick // 2.3 s after the first change: due, though only 1 s after the last
        s <- publisher.status
      yield
        assert(s.lastPublishedAt.isDefined, "should have published 2 s after the first change")
        assertEquals(s.pendingChanges, false)
        assert(Files.exists(work.resolve("data").resolve("t").resolve(s"$tid.json")))
    }

  test("a failed push is kept and retried; the data file is still written"):
    withXa { xa =>
      val (t, _, _, snapshots) = services(xa)
      val work = Files.createTempDirectory("site-offline")
      for
        _ <- IO.blocking {
          new ProcessBuilder("git", "-C", work.toString, "init", "-q").start().waitFor()
        }
        tid <- t.create(NewTournament("Offline", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        publisher <- PublishService.create(xa, snapshots, PublishConfig(work, git = true, delay = 1.second))
        _ <- t.setShowOnWebsite(tid, true)
        s <- publisher.publishNow
      yield
        assert(Files.exists(work.resolve("data").resolve("t").resolve(s"$tid.json")))
        assert(s.pendingPush)
        assert(s.lastError.exists(_.contains("will retry")), s.lastError.toString)
    }

  test("only tournaments switched on are published; switching one off removes it from the website"):
    withXa { xa =>
      val (t, _, _, snapshots) = services(xa)
      val work = Files.createTempDirectory("site-multi")
      def listed = IO.blocking(
        io.circe.parser.parse(Files.readString(work.resolve("data").resolve("tournaments.json"))).toOption.get
      )
      for
        a <- t.create(NewTournament("Spring Open", LocalDate.of(2026, 4, 1))).map(_.toOption.get.id)
        b <- t.create(NewTournament("Charity Cup", LocalDate.of(2026, 5, 16))).map(_.toOption.get.id)
        hidden <- t.create(NewTournament("Test only", LocalDate.of(2026, 6, 1))).map(_.toOption.get.id)
        _ <- t.setShowOnWebsite(a, true)
        _ <- t.setShowOnWebsite(b, true)
        publisher <- PublishService.create(xa, snapshots, PublishConfig(work, git = false, delay = 1.second))
        both <- publisher.publishNow
        index1 <- listed
        _ <- t.setShowOnWebsite(a, false)
        _ <- publisher.publishNow
        index2 <- listed
      yield
        val ids1 =
          index1.hcursor.downField("tournaments").values.get.flatMap(_.hcursor.get[Long]("id").toOption)
        // Other tests' tournaments share this database; look only at this test's three.
        assertEquals(ids1.toList.filter(Set(a, b, hidden)), List(b, a), s"newest first: $ids1")
        assert(!ids1.toList.contains(hidden), "a tournament that is not switched on must not be listed")
        assertEquals(both.shownTournamentIds.filter(Set(a, b, hidden)), List(b, a))
        assert(!Files.exists(work.resolve("data").resolve("t").resolve(s"$hidden.json")))
        val ids2 =
          index2.hcursor.downField("tournaments").values.get.flatMap(_.hcursor.get[Long]("id").toOption)
        assert(!ids2.toList.contains(a))
        assert(
          !Files.exists(work.resolve("data").resolve("t").resolve(s"$a.json")),
          "switched-off file removed"
        )
        assert(Files.exists(work.resolve("data").resolve("t").resolve(s"$b.json")))
    }

  test("the website opens on today's tournament, else the next upcoming, else the most recent"):
    import badminton.domain.Tournament
    val past = Tournament(1, "Past", LocalDate.of(2026, 1, 10), LocalDate.of(2026, 1, 10))
    val soon = Tournament(2, "Soon", LocalDate.of(2026, 6, 1), LocalDate.of(2026, 6, 1))
    val later = Tournament(3, "Later", LocalDate.of(2026, 9, 1), LocalDate.of(2026, 9, 1))
    val today = LocalDate.of(2026, 5, 16)
    assertEquals(SnapshotService.defaultTournament(List(past, soon, later), today).map(_.id), Some(2L))
    assertEquals(
      SnapshotService.defaultTournament(List(past, Tournament(4, "Now", today, today)), today).map(_.id),
      Some(4L)
    )
    assertEquals(SnapshotService.defaultTournament(List(past), today).map(_.id), Some(1L))
    assertEquals(SnapshotService.defaultTournament(Nil, today), None)
    assertEquals(SnapshotService.when(past, today), "past")
    assertEquals(SnapshotService.when(soon, today), "upcoming")

  test("the laptop serves the court-screen site at /site/ with live data, even when not on the website"):
    import org.http4s.*
    import org.http4s.implicits.*
    withXa { xa =>
      val (t, i, d, snapshots) = services(xa)
      val dir = Files.createTempDirectory("public-site")
      Files.writeString(
        dir.resolve("index.html"),
        """<html><head><base href="/"></head><body>site</body></html>"""
      )
      Files.writeString(dir.resolve("main.js"), "console.log(1)")
      val routes = badminton.http
        .SiteRoutes(fs2.io.file.Path.fromNioPath(dir), t, snapshots, d, AnnounceService(xa))
        .orNotFound
      def get(path: String) = routes.run(Request[IO](Method.GET, Uri.unsafeFromString(path)))
      for
        tid <- t
          .create(NewTournament("Venue", LocalDate.of(2026, 5, 16)))
          .map(_.toOption.get.id) // not on the website
        _ <- i.importCsv(tid, "test.csv", csv)
        events <- t.events(tid).map(_.get)
        _ <- d.lock(events.find(_.code == "MS").get.id)
        _ <- d.setCourtOff(tid, 2, off = true)
        _ <- d.setDeskSettings(tid, 10, 20, 45)
        index <- get("/site/").flatMap(_.as[String])
        deepLink <- get("/site/screen").flatMap(_.as[String])
        js <- get("/site/main.js").flatMap(_.as[String])
        list <- get("/site/data/tournaments.json").flatMap(_.as[String])
        data <- get(s"/site/data/t/$tid.json")
        body <- data.as[String]
        missing <- get("/site/data/t/999999.json")
      yield
        assert(index.contains("""<base href="/site/">"""), index)
        assert(deepLink.contains("""<base href="/site/">"""), "unknown paths fall back to index.html")
        assertEquals(js, "console.log(1)")
        assert(list.contains("\"Venue\""), "every tournament is listed for the venue screen")
        assertEquals(data.status, Status.Ok)
        assert(
          data.headers
            .get(org.typelevel.ci.CIString("Cache-Control"))
            .exists(_.head.value.contains("no-store"))
        )
        assert(
          body.contains("\"announceSeconds\" : 45") || body.contains("\"announceSeconds\":45"),
          body.take(300)
        )
        assert(body.contains("\"off\" : true") || body.contains("\"off\":true"), "court 2 is not in action")
        assertEquals(missing.status, Status.NotFound)
    }
