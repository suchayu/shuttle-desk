package badminton.db

import cats.syntax.all.*
import doobie.*
import doobie.implicits.*
import doobie.implicits.javatimedrivernative.*

import java.time.{Instant, LocalDate}

/** Announcement settings of a tournament (columns on tournaments). */
final case class AnnounceSettingsRow(
    speak: Boolean,
    clubs: Boolean,
    twice: Boolean,
    chime: String,
    recordingsAllowed: Boolean,
    ackBy: Option[String],
    ackAt: Option[Instant]
)

/** A player with how their name is announced (no audio bytes). */
final case class PronunciationRow(
    playerKey: String,
    firstName: String,
    lastName: String,
    clubCode: String,
    dob: Option[LocalDate],
    mode: String,
    sayAs: String,
    hasRecording: Boolean,
    consentBy: Option[String],
    consentRole: Option[String],
    recordedAt: Option[Instant]
)

/** Name pronunciations and announcement settings. No business rules here (see AnnounceService). */
object PronunciationRepo:

  def settings(tid: Long): ConnectionIO[Option[AnnounceSettingsRow]] =
    sql"""SELECT speak_calls, speak_clubs, speak_twice, speak_chime, recordings_allowed, recordings_ack_by,
                 recordings_ack_at
          FROM tournaments WHERE id = $tid""".query[AnnounceSettingsRow].option

  def setSettings(
      tid: Long,
      speak: Boolean,
      clubs: Boolean,
      twice: Boolean,
      chime: String
  ): ConnectionIO[Unit] =
    sql"""UPDATE tournaments SET speak_calls = $speak, speak_clubs = $clubs, speak_twice = $twice,
          speak_chime = $chime WHERE id = $tid""".update.run.void

  def allowRecordings(tid: Long, by: String): ConnectionIO[Unit] =
    sql"""UPDATE tournaments SET recordings_allowed = true, recordings_ack_by = $by, recordings_ack_at = now()
          WHERE id = $tid""".update.run.void

  /** Switching recordings off deletes the recordings made so far. */
  def disallowRecordings(tid: Long): ConnectionIO[Int] =
    sql"UPDATE tournaments SET recordings_allowed = false WHERE id = $tid".update.run *> deleteRecordings(tid)

  /** Every registered player of the tournament with their announcement choice (defaults if none saved). */
  def list(tid: Long): ConnectionIO[List[PronunciationRow]] =
    sql"""SELECT p.player_key, p.first_name, p.last_name, p.club_code, p.dob,
                 COALESCE(n.mode, 'voice'), COALESCE(n.say_as, ''), n.audio IS NOT NULL,
                 n.consent_by, n.consent_role, n.recorded_at
          FROM players p
          LEFT JOIN name_pronunciations n ON n.tournament_id = p.tournament_id AND n.player_key = p.player_key
          WHERE p.tournament_id = $tid
          ORDER BY lower(p.last_name), lower(p.first_name)""".query[PronunciationRow].to[List]

  def get(tid: Long, key: String): ConnectionIO[Option[PronunciationRow]] =
    list(tid).map(_.find(_.playerKey == key))

  def save(tid: Long, key: String, mode: String, sayAs: String): ConnectionIO[Unit] =
    sql"""INSERT INTO name_pronunciations (tournament_id, player_key, mode, say_as)
          VALUES ($tid, $key, $mode, $sayAs)
          ON CONFLICT (tournament_id, player_key) DO UPDATE SET mode = EXCLUDED.mode, say_as = EXCLUDED.say_as,
            updated_at = now()""".update.run.void

  def saveRecording(
      tid: Long,
      key: String,
      audio: Array[Byte],
      audioType: String,
      by: String,
      role: String
  ): ConnectionIO[Unit] =
    sql"""INSERT INTO name_pronunciations (tournament_id, player_key, mode, audio, audio_type, consent_by,
                                           consent_role, recorded_at)
          VALUES ($tid, $key, 'recording', $audio, $audioType, $by, $role, now())
          ON CONFLICT (tournament_id, player_key) DO UPDATE SET mode = 'recording', audio = EXCLUDED.audio,
            audio_type = EXCLUDED.audio_type, consent_by = EXCLUDED.consent_by,
            consent_role = EXCLUDED.consent_role, recorded_at = now(), updated_at = now()""".update.run.void

  /** Deletes one player's recording; they go back to the computer voice. */
  def deleteRecording(tid: Long, key: String): ConnectionIO[Unit] =
    sql"""UPDATE name_pronunciations SET audio = NULL, audio_type = NULL, consent_by = NULL, consent_role = NULL,
            recorded_at = NULL, mode = CASE WHEN mode = 'recording' THEN 'voice' ELSE mode END, updated_at = now()
          WHERE tournament_id = $tid AND player_key = $key""".update.run.void

  /** Deletes all of the tournament's recordings; returns how many. */
  def deleteRecordings(tid: Long): ConnectionIO[Int] =
    sql"""UPDATE name_pronunciations SET audio = NULL, audio_type = NULL, consent_by = NULL, consent_role = NULL,
            recorded_at = NULL, mode = CASE WHEN mode = 'recording' THEN 'voice' ELSE mode END, updated_at = now()
          WHERE tournament_id = $tid AND audio IS NOT NULL""".update.run

  /** Tournaments that still hold recordings, with their last day. */
  def withRecordings: ConnectionIO[List[(Long, LocalDate)]] =
    sql"""SELECT t.id, t.end_date FROM tournaments t
          WHERE EXISTS (SELECT 1 FROM name_pronunciations n WHERE n.tournament_id = t.id AND n.audio IS NOT NULL)"""
      .query[(Long, LocalDate)]
      .to[List]

  def audio(tid: Long, key: String): ConnectionIO[Option[(Array[Byte], String)]] =
    sql"""SELECT audio, audio_type FROM name_pronunciations
          WHERE tournament_id = $tid AND player_key = $key AND audio IS NOT NULL"""
      .query[(Array[Byte], String)]
      .option

  /** Sound-alike spellings from the CSV ("How to say your name"); never overwrites one the admin set. */
  def importSayAs(tid: Long, spellings: List[(String, String)]): ConnectionIO[Unit] =
    spellings.filter(_._2.trim.nonEmpty).traverse_ { (key, sayAs) =>
      val s = sayAs.trim.take(200)
      sql"""INSERT INTO name_pronunciations (tournament_id, player_key, say_as) VALUES ($tid, $key, $s)
            ON CONFLICT (tournament_id, player_key) DO UPDATE SET say_as = EXCLUDED.say_as
            WHERE name_pronunciations.say_as = ''""".update.run
    }

  /** People on each side of the given entries: (entry id, player key or None, name, club). */
  def entryPeople(ids: List[Long]): ConnectionIO[List[(Long, Option[String], String, String)]] =
    ids.toNel match
      case None => List.empty[(Long, Option[String], String, String)].pure[ConnectionIO]
      case Some(nel) =>
        (fr"""SELECT e.id, p1.player_key, p1.first_name || ' ' || p1.last_name, p1.club_code,
                     p2.player_key, CASE WHEN p2.id IS NULL THEN e.partner_name ELSE p2.first_name || ' ' || p2.last_name END,
                     COALESCE(p2.club_code, '')
              FROM entries e JOIN players p1 ON p1.id = e.player1_id LEFT JOIN players p2 ON p2.id = e.player2_id
              WHERE """ ++ Fragments.in(fr"e.id", nel))
          .query[(Long, String, String, String, Option[String], Option[String], String)]
          .to[List]
          .map(_.flatMap { (id, k1, n1, c1, k2, n2, c2) =>
            (id, Option(k1), n1, c1) :: n2.filter(_.trim.nonEmpty).map(n => (id, k2, n, c2)).toList
          })
