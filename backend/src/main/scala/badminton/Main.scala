package badminton

import badminton.http.{
  AnnounceRoutes,
  DataRoutes,
  DrawRoutes,
  EventRoutes,
  PublishRoutes,
  Routes,
  SiteRoutes,
  StaticRoutes
}
import badminton.service.*
import cats.effect.*
import cats.syntax.all.*
import com.comcast.ip4s.*
import doobie.hikari.HikariTransactor
import doobie.util.ExecutionContexts
import org.flywaydb.core.Flyway
import org.http4s.{HttpRoutes, Response, Status, Uri}
import org.http4s.dsl.io.*
import org.http4s.headers.Location
import org.http4s.ember.server.EmberServerBuilder
import org.http4s.headers.Origin
import org.http4s.server.middleware.{CORS, Logger}

import java.nio.file.Paths
import scala.concurrent.duration.*

final case class AppConfig(
    dbUrl: String,
    dbUser: String,
    dbPassword: String,
    httpPort: Int,
    adminDir: String,
    /** The built public site, served at /site/ for the venue court screen. */
    publicDir: String,
    /** If set, a read-only screen server for TVs on the local network (Wi-Fi), on all interfaces. */
    screenLanPort: Option[Int],
    publish: PublishConfig
)

object AppConfig:
  /** Reads settings from environment variables; defaults match docker-compose.yml and local development. */
  def fromEnv: AppConfig =
    def env(name: String, default: String) = sys.env.getOrElse(name, default)
    AppConfig(
      dbUrl = env("DB_URL", "jdbc:postgresql://localhost:5432/badminton"),
      dbUser = env("DB_USER", "badminton"),
      dbPassword = env("DB_PASSWORD", "badminton"),
      httpPort = env("HTTP_PORT", "8080").toInt,
      adminDir = env("ADMIN_DIR", "../frontend/dist/admin/browser"),
      publicDir = env("PUBLIC_DIR", "../frontend/dist/public/browser"),
      screenLanPort = sys.env.get("SCREEN_LAN_PORT").flatMap(_.toIntOption),
      publish = PublishConfig(
        // Default: a local folder; the backend serves it at /data, which the public dev server
        // (http://localhost:4300) proxies, so the local public site shows live data.
        snapshotDir = Paths.get(env("PUBLISH_DIR", "../site-data")),
        git = env("PUBLISH_GIT", "false").toBooleanOption.getOrElse(false),
        delay = env("PUBLISH_DELAY_SECONDS", "60").toIntOption.getOrElse(60).seconds
      )
    )

object Database:
  def migrate(cfg: AppConfig): IO[Unit] = IO.blocking {
    Flyway.configure().dataSource(cfg.dbUrl, cfg.dbUser, cfg.dbPassword).load().migrate()
  }.void

  def transactor(cfg: AppConfig): Resource[IO, HikariTransactor[IO]] =
    for
      connectEc <- ExecutionContexts.fixedThreadPool[IO](8)
      xa <- HikariTransactor.newHikariTransactor[IO](
        "org.postgresql.Driver",
        cfg.dbUrl,
        cfg.dbUser,
        cfg.dbPassword,
        connectEc
      )
    yield xa

object Main extends IOApp.Simple:
  def run: IO[Unit] =
    val cfg = AppConfig.fromEnv
    val port = Port.fromInt(cfg.httpPort).getOrElse(port"8080")
    Database.migrate(cfg) >>
      Database
        .transactor(cfg)
        .flatMap { xa =>
          val imports = ImportService(xa)
          val tournaments = TournamentService(xa, imports.refresh)
          val draws = DrawService(xa)
          val eventService = EventService(xa, imports)
          val snapshots = SnapshotService(tournaments, imports, draws)
          val announce = AnnounceService(xa)
          val site = SiteRoutes(fs2.io.file.Path(cfg.publicDir), tournaments, snapshots, draws, announce)
          // Voice recordings are deleted once a tournament is over: checked at start-up and every hour.
          val cleanup = (IO.realTimeInstant
            .map(i => java.time.LocalDate.ofInstant(i, java.time.ZoneId.systemDefault()))
            .flatMap(announce.cleanup)
            .handleErrorWith(e => IO.println(s"Recording clean-up failed: ${e.getMessage}").as(0)) *> IO
            .sleep(1.hour)).foreverM
          Resource.eval(PublishService.create(xa, snapshots, cfg.publish)).flatMap { publisher =>
            val api =
              PublishRoutes.markChanges(publisher)(
                Routes(tournaments, imports) <+> DrawRoutes(draws) <+> EventRoutes(eventService) <+>
                  AnnounceRoutes(announce)
              ) <+>
                PublishRoutes(publisher, snapshots) <+>
                DataRoutes(fs2.io.file.Path.fromNioPath(cfg.publish.snapshotDir)) <+>
                site <+>
                StaticRoutes(fs2.io.file.Path(cfg.adminDir))
            // The admin dev servers run on the same laptop and may call the API directly.
            def local(port: Int) = Origin.Host(Uri.Scheme.http, Uri.RegName("localhost"), Some(port))
            val cors = CORS.policy.withAllowOriginHost(Set(local(4200), local(4300)))
            // Optional: the court screen only (read-only, no admin, no API) for a TV on the venue Wi-Fi.
            val screenOnly = HttpRoutes.of[IO] { case GET -> Root =>
              IO.pure(Response[IO](Status.Found).putHeaders(Location(Uri.unsafeFromString("/site/#/screen"))))
            } <+> site
            val lanScreen = cfg.screenLanPort.flatMap(Port.fromInt) match
              case Some(p) =>
                EmberServerBuilder
                  .default[IO]
                  .withHost(host"0.0.0.0")
                  .withPort(p)
                  .withHttpApp(screenOnly.orNotFound)
                  .build
                  .void
              case None => Resource.unit[IO]
            (publisher.loop.background *> cleanup.background).flatMap(_ =>
              lanScreen *>
                EmberServerBuilder
                  .default[IO]
                  .withHost(host"127.0.0.1")
                  .withPort(port)
                  .withHttpApp(Logger.httpApp(logHeaders = false, logBody = false)(cors(api.orNotFound)))
                  .build
            )
          }
        }
        .useForever
