package badminton.service

import badminton.db.{AnnounceSettingsRow, MatchRepo, PronunciationRepo, PronunciationRow, TournamentRepo}
import badminton.draw.{Announce, NameMode, Segment, Speaker}
import cats.effect.IO
import cats.syntax.all.*
import doobie.Transactor
import doobie.implicits.*

import java.time.{Instant, LocalDate, ZoneId}

final case class AnnounceSettings(
    speak: Boolean,
    clubs: Boolean,
    twice: Boolean,
    chime: String,
    recordingsAllowed: Boolean,
    recordingsAckBy: Option[String],
    recordingsAckAt: Option[Instant]
)

object AnnounceSettings:
  def of(r: AnnounceSettingsRow): AnnounceSettings =
    AnnounceSettings(r.speak, r.clubs, r.twice, r.chime, r.recordingsAllowed, r.ackBy, r.ackAt)

/** A player on the Announcements page. Admin only: never published. */
final case class PlayerName(
    key: String,
    name: String,
    club: String,
    /** Under 17 on the first day: a recording needs a parent or guardian's consent. */
    minor: Boolean,
    mode: String,
    sayAs: String,
    hasRecording: Boolean,
    consentBy: Option[String],
    consentRole: Option[String],
    recordedAt: Option[Instant]
)

final case class AnnounceView(
    settings: AnnounceSettings,
    players: List[PlayerName],
    /** Recordings are deleted automatically after this day (the tournament's last day). */
    recordingsDeletedAfter: LocalDate
)

/** What the venue screen says for one match on court; `hideNames` when a player asked not to be announced. */
final case class CallSpeech(segments: List[Segment], hideNames: Boolean)

/** Spoken court calls: how each name is said, recordings (with consent), and the screen's call text. */
trait AnnounceService:
  def view(tid: Long): IO[Option[AnnounceView]]
  def saveSettings(
      tid: Long,
      speak: Boolean,
      clubs: Boolean,
      twice: Boolean,
      chime: String
  ): IO[Either[String, AnnounceView]]

  /** Turning recordings on needs the admin's name and confirmation that they checked the local rules; turning
    * them off deletes every recording.
    */
  def setRecordingsAllowed(
      tid: Long,
      allowed: Boolean,
      ackBy: String,
      confirmed: Boolean
  ): IO[Either[String, AnnounceView]]
  def savePlayer(tid: Long, key: String, mode: String, sayAs: String): IO[Either[String, AnnounceView]]
  def saveRecording(
      tid: Long,
      key: String,
      audio: Array[Byte],
      audioType: String,
      consentBy: String,
      role: String
  ): IO[Either[String, AnnounceView]]
  def deleteRecording(tid: Long, key: String): IO[Either[String, AnnounceView]]
  def deleteAllRecordings(tid: Long): IO[Either[String, AnnounceView]]

  /** Deletes recordings of tournaments that are over; returns how many tournaments were cleaned. */
  def cleanup(today: LocalDate): IO[Int]

  /** Settings and the call for each match on court (live court screen only, never the website). */
  def speech(tid: Long, onCourt: List[(Int, MatchView)]): IO[(AnnounceSettings, Map[Long, CallSpeech])]

  /** A player's recording for the admin's "Hear" button (admin app on the laptop only). */
  def adminClip(tid: Long, key: String): IO[Option[(Array[Byte], String)]]

  /** A recording, only while that player's match is on court (person `index` in the match's call order). */
  def clip(
      tid: Long,
      matchId: Long,
      index: Int,
      onCourt: List[(Int, MatchView)]
  ): IO[Option[(Array[Byte], String)]]

object AnnounceService:
  def apply(xa: Transactor[IO]): AnnounceService = new AnnounceService:
    private def today: IO[LocalDate] =
      IO.realTimeInstant.map(i => LocalDate.ofInstant(i, ZoneId.systemDefault()))

    def view(tid: Long): IO[Option[AnnounceView]] =
      (TournamentRepo.find(tid), PronunciationRepo.settings(tid), PronunciationRepo.list(tid)).tupled
        .transact(xa)
        .map {
          case (Some(t), Some(s), rows) =>
            Some(AnnounceView(AnnounceSettings.of(s), rows.map(player(t.startDate)), t.endDate))
          case _ => None
        }

    private def player(start: LocalDate)(r: PronunciationRow) = PlayerName(
      r.playerKey,
      s"${r.firstName} ${r.lastName}",
      r.clubCode,
      Announce.isMinor(r.dob, start),
      r.mode,
      r.sayAs,
      r.hasRecording,
      r.consentBy,
      r.consentRole,
      r.recordedAt
    )

    private def viewOr(tid: Long): IO[Either[String, AnnounceView]] =
      view(tid).map(_.toRight("Tournament not found"))

    def saveSettings(
        tid: Long,
        speak: Boolean,
        clubs: Boolean,
        twice: Boolean,
        chime: String
    ): IO[Either[String, AnnounceView]] =
      if !Announce.Chimes.contains(chime) then IO.pure(Left(s"Unknown chime: $chime"))
      else PronunciationRepo.setSettings(tid, speak, clubs, twice, chime).transact(xa) *> viewOr(tid)

    def setRecordingsAllowed(
        tid: Long,
        allowed: Boolean,
        ackBy: String,
        confirmed: Boolean
    ): IO[Either[String, AnnounceView]] =
      if allowed && (!confirmed || ackBy.trim.isEmpty) then
        IO.pure(Left("Type your name and confirm you have checked the local rules on recording voices."))
      else if allowed then
        (PronunciationRepo.allowRecordings(tid, ackBy.trim.take(100)) *>
          MatchRepo.log(
            tid,
            s"Voice recordings switched on (rules checked by ${ackBy.trim.take(100)})",
            "Announcements"
          ))
          .transact(xa) *> viewOr(tid)
      else
        PronunciationRepo
          .disallowRecordings(tid)
          .flatMap(n => MatchRepo.log(tid, s"Voice recordings switched off; $n deleted", "Announcements"))
          .transact(xa) *> viewOr(tid)

    private def withPlayer(tid: Long, key: String)(
        f: (AnnounceView, PlayerName) => IO[Either[String, AnnounceView]]
    ) =
      view(tid).flatMap {
        case None => IO.pure(Left("Tournament not found"))
        case Some(v) =>
          v.players.find(_.key == key) match
            case None    => IO.pure(Left("Player not found"))
            case Some(p) => f(v, p)
      }

    def savePlayer(tid: Long, key: String, mode: String, sayAs: String): IO[Either[String, AnnounceView]] =
      withPlayer(tid, key) { (_, p) =>
        NameMode.parse(mode) match
          case None                                        => IO.pure(Left(s"Unknown option: $mode"))
          case Some(NameMode.Recording) if !p.hasRecording => IO.pure(Left("Record the name first."))
          case Some(_) if sayAs.trim.length > 200 =>
            IO.pure(Left("“Say it as” can be at most 200 characters."))
          case Some(m) =>
            PronunciationRepo.save(tid, key, NameMode.code(m), sayAs.trim).transact(xa) *> viewOr(tid)
      }

    def saveRecording(
        tid: Long,
        key: String,
        audio: Array[Byte],
        audioType: String,
        consentBy: String,
        role: String
    ): IO[Either[String, AnnounceView]] =
      withPlayer(tid, key) { (v, p) =>
        today.flatMap { d =>
          val problem =
            if !v.settings.recordingsAllowed then
              Some("Voice recordings are switched off for this tournament.")
            else if Announce.recordingsExpired(v.recordingsDeletedAfter, d) then
              Some("The tournament is over.")
            else if !audioType.toLowerCase.startsWith("audio/") then Some("That is not a sound recording.")
            else if audio.isEmpty then Some("The recording is empty.")
            else if audio.length > Announce.MaxRecordingBytes then
              Some("The recording is too long (5 seconds at most).")
            else if consentBy.trim.isEmpty then
              Some("Type the name of the person who agreed to the recording.")
            else if role != "self" && role != "guardian" then
              Some("Say who agreed: the player or a parent/guardian.")
            else if p.minor && role != "guardian" then
              Some(s"${p.name} is under 17: a parent or guardian must agree.")
            else None
          problem match
            case Some(msg) => IO.pure(Left(msg))
            case None =>
              PronunciationRepo
                .saveRecording(
                  tid,
                  key,
                  audio,
                  audioType.takeWhile(_ != ';').take(60),
                  consentBy.trim.take(100),
                  role
                )
                .transact(xa) *> viewOr(tid)
        }
      }

    def deleteRecording(tid: Long, key: String): IO[Either[String, AnnounceView]] =
      withPlayer(tid, key)((_, _) => PronunciationRepo.deleteRecording(tid, key).transact(xa) *> viewOr(tid))

    def deleteAllRecordings(tid: Long): IO[Either[String, AnnounceView]] =
      PronunciationRepo
        .deleteRecordings(tid)
        .flatMap(n => MatchRepo.log(tid, s"All voice recordings deleted ($n)", "Announcements").whenA(n > 0))
        .transact(xa) *> viewOr(tid)

    def cleanup(day: LocalDate): IO[Int] =
      PronunciationRepo.withRecordings.transact(xa).flatMap { ts =>
        ts.filter((_, end) => Announce.recordingsExpired(end, day))
          .traverse { (tid, _) =>
            PronunciationRepo
              .deleteRecordings(tid)
              .flatMap(n =>
                MatchRepo.log(tid, s"Voice recordings deleted after the tournament ($n)", "Announcements")
              )
              .transact(xa)
          }
          .map(_.size)
      }

    /** The people in each match on court, in call order (side A then side B), with their announcement choice.
      */
    private def people(
        tid: Long,
        onCourt: List[(Int, MatchView)]
    ): IO[(AnnounceSettings, Map[Long, (List[Speaker], List[Speaker])])] =
      val entryIds = onCourt.flatMap((_, m) => m.a.map(_.entryId).toList ++ m.b.map(_.entryId))
      (
        PronunciationRepo.settings(tid),
        PronunciationRepo.list(tid),
        PronunciationRepo.entryPeople(entryIds)
      ).tupled
        .transact(xa)
        .map { (s, rows, ps) =>
          val settings = s
            .map(AnnounceSettings.of)
            .getOrElse(AnnounceSettings(false, false, false, "none", false, None, None))
          val byKey = rows.map(r => r.playerKey -> r).toMap
          def speaker(k: Option[String], name: String, club: String) =
            k.flatMap(byKey.get) match
              case Some(r) =>
                val mode = NameMode.parse(r.mode).getOrElse(NameMode.Voice)
                Speaker(k, name, club, mode, r.sayAs, r.hasRecording && settings.recordingsAllowed)
              case None => Speaker(k, name, club)
          def side(id: Option[Long]) =
            id.toList.flatMap(i => ps.filter(_._1 == i).map((_, k, n, c) => speaker(k, n, c)))
          settings -> onCourt
            .map((_, m) => m.id -> (side(m.a.map(_.entryId)), side(m.b.map(_.entryId))))
            .toMap
        }

    def speech(tid: Long, onCourt: List[(Int, MatchView)]): IO[(AnnounceSettings, Map[Long, CallSpeech])] =
      people(tid, onCourt).map { (s, byMatch) =>
        s -> onCourt.flatMap { (court, m) =>
          byMatch.get(m.id).map { (a, b) =>
            val order = a ++ b
            val segs = Announce.call(court, m.eventName, m.label, a, b, s.clubs).map { seg =>
              // Recordings are fetched by the person's place in this call, never by player key or id.
              seg.copy(clip =
                seg.clip.map(k => s"data/t/$tid/voice/${m.id}/${order.indexWhere(_.key.contains(k))}")
              )
            }
            m.id -> CallSpeech(segs, Announce.hideNames(a, b))
          }
        }.toMap
      }

    def adminClip(tid: Long, key: String): IO[Option[(Array[Byte], String)]] =
      PronunciationRepo.audio(tid, key).transact(xa)

    def clip(
        tid: Long,
        matchId: Long,
        index: Int,
        onCourt: List[(Int, MatchView)]
    ): IO[Option[(Array[Byte], String)]] =
      val here = onCourt.filter(_._2.id == matchId)
      if here.isEmpty then IO.pure(None)
      else
        people(tid, here).flatMap { (s, byMatch) =>
          byMatch.get(matchId).flatMap((a, b) => (a ++ b).lift(index)) match
            case Some(p) if s.recordingsAllowed && p.mode == NameMode.Recording && p.hasRecording =>
              p.key.fold(IO.pure(None))(k => PronunciationRepo.audio(tid, k).transact(xa))
            case _ => IO.pure(None)
        }
