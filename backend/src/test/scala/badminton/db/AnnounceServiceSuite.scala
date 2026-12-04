package badminton.db

import badminton.domain.NewTournament
import badminton.service.*
import cats.effect.IO
import doobie.Transactor
import org.http4s.*
import org.http4s.implicits.*

import java.nio.file.Files
import java.time.LocalDate

class AnnounceServiceSuite extends PostgresSuite:
  private val csv = scala.io.Source.fromResource("registrations-test.csv").mkString
  private val audio = Array.fill[Byte](3000)(1)
  // Recordings are refused once a tournament is over, so the test tournaments are in the future.
  private val start = LocalDate.now().plusDays(30)

  private def setup(xa: Transactor[IO]): IO[(Long, AnnounceView)] =
    for
      tid <- TournamentService(xa)
        .create(NewTournament("Calls", start))
        .map(_.toOption.get.id)
      _ <- ImportService(xa).importCsv(tid, "test.csv", csv)
      v <- AnnounceService(xa).view(tid).map(_.get)
    yield (tid, v)

  test("defaults: computer voice for everyone, chime on, said twice, no clubs, recordings off"):
    withXa { xa =>
      for (_, v) <- setup(xa)
      yield
        assert(v.players.nonEmpty)
        assert(v.players.forall(p => p.mode == "voice" && !p.hasRecording))
        assertEquals(
          (v.settings.speak, v.settings.twice, v.settings.clubs, v.settings.chime),
          (true, true, false, "tring")
        )
        assert(!v.settings.recordingsAllowed)
    }

  test("settings and “Say it as” are saved; unknown chimes and options are refused"):
    withXa { xa =>
      val a = AnnounceService(xa)
      for
        (tid, v) <- setup(xa)
        key = v.players.head.key
        s <- a.saveSettings(tid, speak = true, clubs = true, twice = false, chime = "dingdong")
        badChime <- a.saveSettings(tid, true, true, true, "foghorn")
        saved <- a.savePlayer(tid, key, "voice", "  shi-VAWN WIN ")
        badMode <- a.savePlayer(tid, key, "shout", "")
        noRec <- a.savePlayer(tid, key, "recording", "")
        none <- a.savePlayer(tid, key, "none", "")
      yield
        assertEquals(s.map(_.settings.chime), Right("dingdong"))
        assert(s.exists(v => v.settings.clubs && !v.settings.twice))
        assert(badChime.isLeft)
        assertEquals(saved.map(_.players.find(_.key == key).get.sayAs), Right("shi-VAWN WIN"))
        assert(badMode.isLeft)
        assert(noRec.left.exists(_.contains("Record")), "recording can't be chosen before recording")
        assertEquals(none.map(_.players.find(_.key == key).get.mode), Right("none"))
    }

  test("recordings: off until the admin confirms the local rules; consent and guardian checks"):
    withXa { xa =>
      val a = AnnounceService(xa)
      for
        (tid, v) <- setup(xa)
        adult = v.players.find(!_.minor).get
        minor = v.players.find(_.minor).get
        whileOff <- a.saveRecording(tid, adult.key, audio, "audio/webm", "Self", "self")
        noAck <- a.setRecordingsAllowed(tid, allowed = true, ackBy = "Sam", confirmed = false)
        on <- a.setRecordingsAllowed(tid, allowed = true, ackBy = "Sam Scorer", confirmed = true)
        notAudio <- a.saveRecording(tid, adult.key, audio, "image/png", "Self", "self")
        tooBig <- a.saveRecording(tid, adult.key, Array.fill[Byte](300000)(1), "audio/webm", "Self", "self")
        noConsent <- a.saveRecording(tid, adult.key, audio, "audio/webm", " ", "self")
        minorSelf <- a.saveRecording(tid, minor.key, audio, "audio/webm", minor.name, "self")
        minorOk <- a.saveRecording(tid, minor.key, audio, "audio/webm", "Parent Name", "guardian")
        ok <- a.saveRecording(tid, adult.key, audio, "audio/webm;codecs=opus", adult.name, "self")
        clip <- a.adminClip(tid, adult.key)
        one <- a.deleteRecording(tid, adult.key)
        off <- a.setRecordingsAllowed(tid, allowed = false, ackBy = "", confirmed = false)
      yield
        assert(whileOff.left.exists(_.contains("switched off")), whileOff.toString)
        assert(noAck.isLeft)
        assertEquals(on.map(_.settings.recordingsAckBy), Right(Some("Sam Scorer")))
        assert(notAudio.isLeft && tooBig.isLeft && noConsent.isLeft)
        assert(minorSelf.left.exists(_.contains("parent or guardian")), minorSelf.toString)
        assert(minorOk.isRight)
        val p = ok.toOption.get.players.find(_.key == adult.key).get
        assert(p.hasRecording && p.mode == "recording" && p.consentRole.contains("self"))
        assertEquals(clip.map(_._2), Some("audio/webm"))
        assertEquals(one.map(_.players.find(_.key == adult.key).get.mode), Right("voice"))
        assert(off.exists(v => !v.settings.recordingsAllowed && v.players.forall(!_.hasRecording)))
    }

  test("recordings are deleted after the tournament's last day, not before"):
    withXa { xa =>
      val a = AnnounceService(xa)
      for
        (tid, v) <- setup(xa)
        _ <- a.setRecordingsAllowed(tid, allowed = true, ackBy = "Sam", confirmed = true)
        adult = v.players.find(!_.minor).get
        _ <- a.saveRecording(tid, adult.key, audio, "audio/webm", adult.name, "self")
        sameDay <- a.cleanup(start) *> a.view(tid).map(_.get)
        _ <- a.cleanup(start.plusDays(1))
        after <- a.view(tid).map(_.get)
      yield
        assert(sameDay.players.exists(_.hasRecording))
        assert(after.players.forall(!_.hasRecording))
    }

  test("the CSV “How to say your name” column fills the spelling but never overwrites the admin's"):
    withXa { xa =>
      val header =
        "First Name,Last Name,Gender,Date of Birth,Club,Skill Level,Open Men's Singles,How to say your name"
      val file =
        s"$header\nSean,Oh,Male,1990-01-01,CBA,B,Yes,Shawn Oh\nAoife,Byrne,Female,1990-01-01,CBA,B,,EE-fa\n"
      val a = AnnounceService(xa)
      for
        tid <- TournamentService(xa)
          .create(NewTournament("CSV", start))
          .map(_.toOption.get.id)
        _ <- ImportService(xa).importCsv(tid, "a.csv", file)
        first <- a.view(tid).map(_.get)
        _ <- a.savePlayer(tid, "sean oh", "voice", "SHAWN oh")
        _ <- ImportService(xa).importCsv(tid, "a.csv", file)
        again <- a.view(tid).map(_.get)
      yield
        assertEquals(first.players.find(_.key == "sean oh").map(_.sayAs), Some("Shawn Oh"))
        assertEquals(again.players.find(_.key == "sean oh").map(_.sayAs), Some("SHAWN oh"))
    }

  test(
    "live screen data carries the call for matches on court; a recording only while its match is on court"
  ):
    withXa { xa =>
      val t = TournamentService(xa)
      val i = ImportService(xa)
      val d = DrawService(xa)
      val a = AnnounceService(xa)
      val snapshots = SnapshotService(t, i, d)
      val dir = Files.createTempDirectory("public-site")
      Files.writeString(dir.resolve("index.html"), """<html><head><base href="/"></head></html>""")
      val routes = badminton.http.SiteRoutes(fs2.io.file.Path.fromNioPath(dir), t, snapshots, d, a).orNotFound
      def get(path: String) = routes.run(Request[IO](Method.GET, Uri.unsafeFromString(path)))
      for
        (tid, v) <- setup(xa)
        events <- t.events(tid).map(_.get)
        locked <- d.lock(events.find(_.code == "MS").get.id).map(_.toOption.get)
        m = locked.matches.find(_.status == "Ready").get
        player = v.players.find(_.name == m.a.get.names).get
        _ <- a.setRecordingsAllowed(tid, allowed = true, ackBy = "Sam", confirmed = true)
        _ <- a.saveRecording(tid, player.key, audio, "audio/webm", player.name, "self")
        _ <- a.savePlayer(tid, v.players.find(_.name == m.b.get.names).get.key, "voice", "Say Me")
        _ <- d.call(m.id, 1)
        live <- get(s"/site/data/t/$tid.json").flatMap(_.as[String])
        published <- snapshots.build(tid).map(_.get.noSpaces)
        clip <- get(s"/site/data/t/$tid/voice/${m.id}/0")
        wrongPlace <- get(s"/site/data/t/$tid/voice/${m.id}/1")
        _ <- d.uncall(m.id)
        afterUncall <- get(s"/site/data/t/$tid/voice/${m.id}/0")
      yield
        assert(live.contains("\"speech\""), live.take(200))
        assert(live.contains("Court 1."), "the call text for the match on court")
        assert(live.contains("Say Me"), "the “Say it as” spelling is spoken")
        assert(
          live.contains(s"data/t/$tid/voice/${m.id}/0"),
          "the recording is addressed by place, not by key"
        )
        assert(!live.contains(player.key), "player keys are not exposed")
        assert(!published.contains("speech") && !published.contains("Say Me"), "never on the website")
        assertEquals(clip.status, Status.Ok)
        assertEquals(wrongPlace.status, Status.NotFound, "the other player has no recording")
        assertEquals(afterUncall.status, Status.NotFound, "not served once the match leaves the court")
    }
