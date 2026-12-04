package badminton.service

import badminton.db.*
import badminton.domain.*
import badminton.importer.*
import cats.effect.IO
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*

final case class ImportView(summary: Option[ImportSummary], issues: List[Issue], entries: Int, hidden: Int)

final case class EntryView(row: EntryRow, waitList: Boolean)

final case class EventEntries(
    eventId: Long,
    code: String,
    name: String,
    ageGroup: AgeGroup,
    discipline: Discipline,
    maxEntries: Int,
    locked: Boolean,
    entries: List[EntryView]
)

trait ImportService:
  /** Replaces the tournament's registrations with the CSV and re-applies every earlier decision. */
  def importCsv(tid: Long, fileName: String, csv: String): IO[Either[String, ImportView]]
  def view(tid: Long): IO[Option[ImportView]]

  /** Re-applies the rules after the tournament's events change (added, removed, new day or age rule). */
  def refresh(tid: Long): IO[Unit]
  def decide(tid: Long, issueKey: String, action: String): IO[Either[String, ImportView]]
  def undo(tid: Long, issueKey: String): IO[Either[String, ImportView]]
  def entries(tid: Long): IO[Option[List[EventEntries]]]

object ImportService:

  /** Wait list: visible entries beyond the event's limit, in registration order. */
  def withWaitList(max: Int, rows: List[EntryRow]): List[EntryView] =
    val visible = rows.filter(r => !r.hidden && !r.withdrawn).sortBy(_.regOrder).map(_.id)
    val waiting = visible.drop(max).toSet
    rows.sortBy(_.regOrder).map(r => EntryView(r, waiting(r.id)))

  def apply(xa: Transactor[IO]): ImportService = new ImportService:

    private def exists(tid: Long): ConnectionIO[Boolean] = TournamentRepo.find(tid).map(_.isDefined)

    /** Applies the rules to the stored registrations, using the events this tournament offers and their days.
      */
    private def analysis(tid: Long): ConnectionIO[Analysis] =
      for
        t <- TournamentRepo.find(tid)
        events <- TournamentRepo.events(tid)
        regs <- ImportRepo.registrations(tid)
        fixes <- ImportRepo.fixes(tid)
      yield Rules.analyse(regs, fixes, events.map(EventRule.of(_, t.get.startDate)))

    /** Re-derives players and entries. Events whose draw is locked keep their entries (use Edit draw). */
    private def recompute(tid: Long): ConnectionIO[ImportView] =
      for
        a <- analysis(tid)
        ids <- ImportRepo.upsertPlayers(tid, a.players)
        regs <- ImportRepo.registrations(tid)
        _ <- PronunciationRepo.importSayAs(tid, regs.map(r => r.key -> r.sayAs.getOrElse("")))
        events <- ImportRepo.eventIds(tid)
        byEvent = a.entries.groupBy(_.eventCode)
        _ <- events.toList.traverse_ { case (code, (eventId, locked)) =>
          if locked then ().pure[ConnectionIO]
          else ImportRepo.syncEntries(eventId, byEvent.getOrElse(code, Nil), ids)
        }
        summary <- ImportRepo.summary(tid)
      yield ImportView(summary, a.issues, a.entries.size, a.entries.count(_.hidden))

    def importCsv(tid: Long, fileName: String, csv: String): IO[Either[String, ImportView]] =
      (for
        ok <- exists(tid)
        events <- TournamentRepo.events(tid)
        custom = events.filter(_.custom).map(e => e.code -> e.name)
        view <-
          if !ok then Left(s"Tournament $tid not found").pure[ConnectionIO]
          else
            FormMapping.parse(csv, custom) match
              case Left(err) => Left(err).pure[ConnectionIO]
              case Right(form) if form.registrations.isEmpty =>
                Left("No registrations found in the file.").pure[ConnectionIO]
              case Right(form) =>
                (ImportRepo.replaceRegistrations(tid, form.registrations) *>
                  ImportRepo.saveSummary(tid, fileName, form) *>
                  recompute(tid)).map(Right(_))
      yield view).transact(xa)

    def refresh(tid: Long): IO[Unit] =
      ImportRepo
        .summary(tid)
        .flatMap(s => if s.isDefined then recompute(tid).void else ().pure[ConnectionIO])
        .transact(xa)

    def view(tid: Long): IO[Option[ImportView]] =
      (for
        ok <- exists(tid)
        summary <- ImportRepo.summary(tid)
        v <-
          if !ok then None.pure[ConnectionIO]
          else if summary.isEmpty then Some(ImportView(None, Nil, 0, 0)).pure[ConnectionIO]
          else
            analysis(tid)
              .map(a => Some(ImportView(summary, a.issues, a.entries.size, a.entries.count(_.hidden))))
      yield v).transact(xa)

    def decide(tid: Long, issueKey: String, action: String): IO[Either[String, ImportView]] =
      (for
        ok <- exists(tid)
        result <-
          if !ok then Left(s"Tournament $tid not found").pure[ConnectionIO]
          else
            analysis(tid).flatMap { a =>
              a.issues.find(_.key == issueKey) match
                case None => Left("That problem no longer exists. Reload the page.").pure[ConnectionIO]
                case Some(issue) if !issue.actions.exists(_.id == action) =>
                  Left(s"\"$action\" is not an option for this problem.").pure[ConnectionIO]
                case Some(_) => (ImportRepo.setFix(tid, issueKey, action) *> recompute(tid)).map(Right(_))
            }
      yield result).transact(xa)

    def undo(tid: Long, issueKey: String): IO[Either[String, ImportView]] =
      (for
        ok <- exists(tid)
        result <-
          if !ok then Left(s"Tournament $tid not found").pure[ConnectionIO]
          else (ImportRepo.deleteFix(tid, issueKey) *> recompute(tid)).map(Right(_))
      yield result).transact(xa)

    def entries(tid: Long): IO[Option[List[EventEntries]]] =
      (for
        ok <- exists(tid)
        events <- TournamentRepo.events(tid)
        locked <- ImportRepo.eventIds(tid)
        rows <- ImportRepo.entries(tid)
      yield Option.when(ok) {
        val byEvent = rows.groupBy(_.eventId)
        events.map { e =>
          EventEntries(
            e.id,
            e.code,
            e.name,
            e.ageGroup,
            e.discipline,
            e.maxEntries,
            locked.get(e.code).exists(_._2),
            withWaitList(e.maxEntries, byEvent.getOrElse(e.id, Nil))
          )
        }
      }).transact(xa)
