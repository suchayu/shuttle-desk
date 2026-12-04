package badminton.db

import badminton.db.Metas.given
import badminton.importer.*
import badminton.importer.RegistrationJson.given
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*
import doobie.implicits.javatimedrivernative.*
import io.circe.parser.decode
import io.circe.syntax.*

import java.time.{Instant, LocalDate}

final case class ImportSummary(
    fileName: String,
    importedAt: Instant,
    registrations: Int,
    blankRows: Int,
    unknownColumns: List[String],
    badRows: List[String]
)

/** One entry as the admin sees it: names, clubs and status (includes private seeding data). */
final case class EntryRow(
    id: Long,
    eventId: Long,
    entryKey: String,
    player1: String,
    club1: String,
    player2: Option[String],
    club2: Option[String],
    partnerName: Option[String],
    partnerStatus: PartnerStatus,
    teamLevel: Int,
    regOrder: Int,
    hidden: Boolean,
    withdrawn: Boolean,
    seed: Option[Int],
    bye: Boolean,
    player1Id: Long,
    player2Id: Option[Long]
) derives Read:
  def playerIds: Set[Long] = Set(player1Id) ++ player2Id
  def names: String = (List(player1) ++ player2.orElse(partnerName)).mkString(" / ")
  def clubs: String = (List(club1) ++ club2).mkString(" / ")

object ImportRepo:

  // ---- registrations and the import summary -------------------------------------------------------------

  def replaceRegistrations(tid: Long, regs: List[Registration]): ConnectionIO[Unit] =
    sql"DELETE FROM registrations WHERE tournament_id = $tid".update.run *>
      Update[(Long, Int, String)](
        "INSERT INTO registrations (tournament_id, row_no, data) VALUES (?, ?, ?::jsonb)"
      )
        .updateMany(regs.map(r => (tid, r.row, r.asJson.noSpaces)))
        .void

  def registrations(tid: Long): ConnectionIO[List[Registration]] =
    sql"SELECT data::text FROM registrations WHERE tournament_id = $tid ORDER BY row_no"
      .query[String]
      .to[List]
      .map(_.flatMap(s => decode[Registration](s).toOption).map(fixFutureBirthYear))

  /** Rows imported before the two-digit-year fix may hold birth dates like 2085; move them back a century. */
  private def fixFutureBirthYear(r: Registration): Registration =
    val thisYear = java.time.LocalDate.now().getYear
    r.copy(dob = r.dob.map(d => if d.getYear > thisYear then d.minusYears(100) else d))

  def saveSummary(tid: Long, fileName: String, form: ParsedForm): ConnectionIO[Unit] =
    val unknown = form.unknownColumns.asJson.noSpaces
    val bad = form.badRows.map((row, msg) => s"Row $row: $msg").asJson.noSpaces
    sql"""INSERT INTO imports (tournament_id, file_name, imported_at, registrations, blank_rows, unknown_columns, bad_rows)
          VALUES ($tid, $fileName, now(), ${form.registrations.size}, ${form.blankRows}, $unknown::jsonb, $bad::jsonb)
          ON CONFLICT (tournament_id) DO UPDATE SET
            file_name = EXCLUDED.file_name, imported_at = EXCLUDED.imported_at,
            registrations = EXCLUDED.registrations, blank_rows = EXCLUDED.blank_rows,
            unknown_columns = EXCLUDED.unknown_columns, bad_rows = EXCLUDED.bad_rows""".update.run.void

  def summary(tid: Long): ConnectionIO[Option[ImportSummary]] =
    sql"""SELECT file_name, imported_at, registrations, blank_rows, unknown_columns::text, bad_rows::text
          FROM imports WHERE tournament_id = $tid"""
      .query[(String, Instant, Int, Int, String, String)]
      .map((f, at, n, blank, unknown, bad) =>
        ImportSummary(
          f,
          at,
          n,
          blank,
          decode[List[String]](unknown).getOrElse(Nil),
          decode[List[String]](bad).getOrElse(Nil)
        )
      )
      .option

  // ---- admin decisions ----------------------------------------------------------------------------------

  def fixes(tid: Long): ConnectionIO[Map[String, String]] =
    sql"SELECT issue_key, action FROM import_fixes WHERE tournament_id = $tid"
      .query[(String, String)]
      .to[List]
      .map(_.toMap)

  def setFix(tid: Long, key: String, action: String): ConnectionIO[Unit] =
    sql"""INSERT INTO import_fixes (tournament_id, issue_key, action) VALUES ($tid, $key, $action)
          ON CONFLICT (tournament_id, issue_key) DO UPDATE SET action = EXCLUDED.action, decided_at = now()""".update.run.void

  def deleteFix(tid: Long, key: String): ConnectionIO[Unit] =
    sql"DELETE FROM import_fixes WHERE tournament_id = $tid AND issue_key = $key".update.run.void

  // ---- players and entries (derived from registrations + decisions) -----------------------------------------

  /** Inserts or updates players by their name key; returns key -> id. */
  def upsertPlayers(tid: Long, players: List[PlayerRecord]): ConnectionIO[Map[String, Long]] =
    players
      .traverse { p =>
        sql"""INSERT INTO players (tournament_id, player_key, first_name, last_name, email, phone, dob, gender,
                                   club_raw, club_code, level_points, submitted_at)
              VALUES ($tid, ${p.key}, ${p.firstName}, ${p.lastName}, ${p.email}, ${p.phone}, ${p.dob}, ${p.gender},
                      ${p.clubRaw}, ${p.clubCode}, ${p.levelPoints}, ${p.submittedAt})
              ON CONFLICT (tournament_id, player_key) DO UPDATE SET
                first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, email = EXCLUDED.email,
                phone = EXCLUDED.phone, dob = EXCLUDED.dob, gender = EXCLUDED.gender, club_raw = EXCLUDED.club_raw,
                club_code = EXCLUDED.club_code, level_points = EXCLUDED.level_points,
                submitted_at = EXCLUDED.submitted_at""".update
          .withUniqueGeneratedKeys[Long]("id")
          .map(p.key -> _)
      }
      .map(_.toMap)

  def eventIds(tid: Long): ConnectionIO[Map[String, (Long, Boolean)]] =
    sql"SELECT code, id, draw_locked_at IS NOT NULL FROM events WHERE tournament_id = $tid"
      .query[(String, Long, Boolean)]
      .to[List]
      .map(_.map((c, id, locked) => c -> (id, locked)).toMap)

  /** Makes the event's entries match the analysis. Keeps seeds, byes and withdrawals of surviving entries. */
  def syncEntries(
      eventId: Long,
      entries: List[EntryRecord],
      playerIds: Map[String, Long]
  ): ConnectionIO[Unit] =
    val upserts = entries.traverse_ { e =>
      val p1 = playerIds(e.player1)
      val p2 = e.player2.map(playerIds)
      sql"""INSERT INTO entries (event_id, entry_key, player1_id, player2_id, partner_name, partner_status,
                                 team_level, registered_at, reg_order, hidden)
            VALUES ($eventId, ${e.key}, $p1, $p2, ${e.partnerName}, ${e.partnerStatus}, ${e.teamLevel},
                    ${e.registeredAt}, ${e.order}, ${e.hidden})
            ON CONFLICT (event_id, entry_key) DO UPDATE SET
              player1_id = EXCLUDED.player1_id, player2_id = EXCLUDED.player2_id,
              partner_name = EXCLUDED.partner_name, partner_status = EXCLUDED.partner_status,
              team_level = EXCLUDED.team_level, registered_at = EXCLUDED.registered_at,
              reg_order = EXCLUDED.reg_order, hidden = EXCLUDED.hidden""".update.run
    }
    val keys = entries.map(_.key)
    val delete = keys.toNel match
      case Some(nel) =>
        (fr"DELETE FROM entries WHERE event_id = $eventId AND NOT" ++ Fragments.in(
          fr"entry_key",
          nel
        )).update.run
      case None => sql"DELETE FROM entries WHERE event_id = $eventId".update.run
    upserts *> delete.void

  def entries(tid: Long): ConnectionIO[List[EntryRow]] =
    sql"""SELECT e.id, e.event_id, e.entry_key,
                 p1.first_name || ' ' || p1.last_name, p1.club_code,
                 p2.first_name || ' ' || p2.last_name, p2.club_code,
                 e.partner_name, e.partner_status, e.team_level, e.reg_order, e.hidden, e.withdrawn, e.seed, e.bye,
                 e.player1_id, e.player2_id
          FROM entries e
          JOIN events ev ON ev.id = e.event_id
          JOIN players p1 ON p1.id = e.player1_id
          LEFT JOIN players p2 ON p2.id = e.player2_id
          WHERE ev.tournament_id = $tid
          ORDER BY ev.id, e.reg_order"""
      .query[EntryRow]
      .to[List]
