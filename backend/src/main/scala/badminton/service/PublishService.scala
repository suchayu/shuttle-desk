package badminton.service

import badminton.db.TournamentRepo
import badminton.domain.Tournament
import cats.effect.{IO, Ref}
import cats.syntax.all.*
import doobie.*
import doobie.implicits.*
import io.circe.Json

import java.nio.charset.StandardCharsets
import java.nio.file.{Files, Path, StandardCopyOption}
import java.time.{Duration, Instant, LocalDate, ZoneId}
import scala.concurrent.duration.*
import scala.jdk.CollectionConverters.*

/** Where the public data files go and whether to push them to GitHub.
  *
  * Files written under `data/`: `tournaments.json` (the list for the website's tournament picker) and
  * `t/<id>.json` for every tournament switched on with "Show on website".
  *
  * @param snapshotDir
  *   folder that receives data/ (a git working copy of the site's data branch when git is enabled; for local
  *   testing the public dev server's asset folder)
  * @param git
  *   commit and push after writing
  * @param delay
  *   publish this long after the first unpublished change, batching every change made meanwhile
  */
final case class PublishConfig(snapshotDir: Path, git: Boolean, delay: FiniteDuration)

final case class PublishStatus(
    snapshotDir: String,
    gitEnabled: Boolean,
    /** Tournaments shown on the website, newest first; the first is the one the website opens on. */
    shownTournamentIds: List[Long],
    paused: Boolean,
    pendingChanges: Boolean,
    pendingPush: Boolean,
    lastPublishedAt: Option[Instant],
    lastPushedAt: Option[Instant],
    lastError: Option[String],
    nextPublishInSeconds: Option[Long]
)

/** Batched publishing: the first change starts the clock (default 60 s); changes made meanwhile join the same
  * batch, then everything is written and pushed once. Later changes don't restart the clock, so a busy desk
  * still publishes on time. Keeps working offline: a failed push is retried on the next tick.
  */
final class PublishService(
    xa: Transactor[IO],
    snapshots: SnapshotService,
    cfg: PublishConfig,
    state: Ref[IO, PublishService.State]
):
  import PublishService.*

  private def shown: IO[List[Tournament]] = TournamentRepo.shown.transact(xa)

  def markChanged: IO[Unit] =
    IO.realTimeInstant.flatMap(now =>
      state.update(s => if s.dirty then s else s.copy(dirty = true, lastChange = Some(now)))
    )

  def status: IO[PublishStatus] =
    for
      s <- state.get
      ts <- shown
      now <- IO.realTimeInstant
    yield PublishStatus(
      cfg.snapshotDir.toAbsolutePath.toString,
      cfg.git,
      ts.map(_.id),
      s.paused,
      s.dirty,
      s.pushPending,
      s.lastPublished,
      s.lastPushed,
      s.lastError,
      s.lastChange
        .filter(_ => s.dirty && !s.paused)
        .map(c => math.max(0L, cfg.delay.toSeconds - Duration.between(c, now).getSeconds))
    )

  def setPaused(paused: Boolean): IO[PublishStatus] = state.update(_.copy(paused = paused)) *> status

  def publishNow: IO[PublishStatus] = publish *> status

  /** Called every few seconds by the background loop. */
  def tick: IO[Unit] =
    for
      s <- state.get
      now <- IO.realTimeInstant
      due = s.dirty && !s.paused && s.lastChange.exists(c =>
        Duration.between(c, now).toMillis >= cfg.delay.toMillis
      )
      _ <- if due then publish else if s.pushPending && !s.paused then push else IO.unit
    yield ()

  def loop: IO[Nothing] = (IO.sleep(5.seconds) *> tick.handleErrorWith(_ => IO.unit)).foreverM

  /** Writes the tournament list and one file per shown tournament; removes files of tournaments switched off.
    */
  private def publish: IO[Unit] =
    (for
      _ <- state.update(_.copy(dirty = false))
      ts <- shown
      today <- IO.realTimeInstant.map(i => LocalDate.ofInstant(i, ZoneId.systemDefault()))
      files <- ts.traverse(t => snapshots.build(t.id).map(_.map(t.id -> _)))
      data = cfg.snapshotDir.resolve("data")
      _ <- IO.blocking {
        files.flatten.foreach((id, json) => writeIfChanged(data.resolve("t").resolve(s"$id.json"), json))
        writeIfChanged(data.resolve("tournaments.json"), SnapshotService.index(ts, today))
        removeStale(data.resolve("t"), ts.map(_.id).toSet)
        Files.deleteIfExists(data.resolve("tournament.json")) // single-tournament file from earlier versions
      }
      now <- IO.realTimeInstant
      _ <- state.update(_.copy(lastPublished = Some(now), lastError = None, pushPending = cfg.git))
      _ <- if cfg.git then push else IO.unit
    yield ())
      .handleErrorWith(e =>
        state.update(
          _.copy(
            dirty = true,
            lastError = Some(s"Could not write the data file (${e.getClass.getSimpleName}): ${e.getMessage}")
          )
        )
      )

  private def push: IO[Unit] =
    IO.blocking(gitPublish(cfg.snapshotDir)).flatMap {
      case Right(_) =>
        IO.realTimeInstant
          .flatMap(now => state.update(_.copy(pushPending = false, lastPushed = Some(now), lastError = None)))
      case Left(err) =>
        state.update(
          _.copy(pushPending = true, lastError = Some(s"Push to GitHub failed (will retry): $err"))
        )
    }

object PublishService:
  final case class State(
      dirty: Boolean = false,
      paused: Boolean = false,
      /** When the batch waiting to be published started (its first change). */
      lastChange: Option[Instant] = None,
      lastPublished: Option[Instant] = None,
      pushPending: Boolean = false,
      lastPushed: Option[Instant] = None,
      lastError: Option[String] = None
  )

  def create(xa: Transactor[IO], snapshots: SnapshotService, cfg: PublishConfig): IO[PublishService] =
    Ref.of[IO, State](State()).map(new PublishService(xa, snapshots, cfg, _))

  /** True when the file already holds the same data apart from its "generatedAt" time. */
  def sameIgnoringTime(existing: String, next: Json): Boolean =
    def strip(j: Json) = j.mapObject(_.remove("generatedAt"))
    io.circe.parser.parse(existing).toOption.exists(old => strip(old) == strip(next))

  /** Writes the file only when its data changed, so "Results as of" keeps the time of the last real change
    * and an unchanged publish leaves nothing for git to commit (no push, no website build).
    */
  def writeIfChanged(target: Path, json: Json): Unit =
    val unchanged =
      Files.exists(target) && sameIgnoringTime(Files.readString(target, StandardCharsets.UTF_8), json)
    if !unchanged then writeAtomically(target, json.spaces2)

  /** Write to a temp file, then rename, so the website never reads a half-written file.
    *
    * On Windows another program (a dev server, an editor, antivirus) may hold the target open, which makes
    * the rename fail. Retry briefly, then fall back to overwriting the file in place.
    */
  def writeAtomically(target: Path, content: String): Unit =
    Files.createDirectories(target.getParent)
    val tmp = target.resolveSibling(target.getFileName.toString + ".tmp")
    Files.writeString(tmp, content, StandardCharsets.UTF_8)
    def tryMove(): Boolean =
      try
        Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        true
      catch case _: java.io.IOException => false
    val moved = (1 to 5).exists { attempt =>
      tryMove() || { Thread.sleep(100L * attempt); false }
    }
    if !moved then
      Files.writeString(target, content, StandardCharsets.UTF_8)
      Files.deleteIfExists(tmp)

  /** Deletes t/<id>.json files of tournaments that are no longer shown, so they disappear from the website.
    */
  def removeStale(dir: Path, keep: Set[Long]): Unit =
    if Files.isDirectory(dir) then
      val stream = Files.list(dir)
      try
        stream.iterator.asScala
          .filter { p =>
            val name = p.getFileName.toString
            name.endsWith(".json") && !name.stripSuffix(".json").toLongOption.exists(keep)
          }
          .foreach(Files.deleteIfExists)
      finally stream.close()

  private def run(dir: Path, args: String*): Either[String, String] =
    val pb = new ProcessBuilder((List("git", "-C", dir.toString) ++ args).asJava).redirectErrorStream(true)
    val p = pb.start()
    val out = new String(p.getInputStream.readAllBytes(), StandardCharsets.UTF_8).trim
    if p.waitFor() == 0 then Right(out)
    else Left(out.linesIterator.toList.lastOption.getOrElse(s"git ${args.head} failed"))

  /** The data branch keeps a single commit that is amended and force-pushed, so history stays small.
    *
    * Commits only when the data changed and pushes only when GitHub does not have that commit yet: every push
    * starts a website build, so an unchanged publish must not push. A push that failed earlier is still sent.
    */
  def gitPublish(dir: Path): Either[String, Unit] =
    for
      _ <- run(dir, "add", "-A", "data")
      hasHead = run(dir, "rev-parse", "--verify", "HEAD").isRight
      staged = run(dir, "diff", "--cached", "--quiet").isLeft // exit 1: something to commit
      msg = s"Publish results ${Instant.now()}"
      _ <-
        if !staged && hasHead then Right("nothing to commit")
        else if hasHead then run(dir, "commit", "--amend", "-m", msg)
        else run(dir, "commit", "-m", msg)
      head = run(dir, "rev-parse", "HEAD").toOption
      branch = run(dir, "rev-parse", "--abbrev-ref", "HEAD").toOption
      onGitHub = branch.flatMap(b =>
        run(dir, "rev-parse", "--verify", "-q", s"refs/remotes/origin/$b").toOption
      )
      _ <-
        if head.isDefined && head == onGitHub then Right("up to date")
        else run(dir, "push", "--force", "origin", "HEAD")
    yield ()
