package badminton.http

import badminton.service.{PublishService, PublishStatus, SnapshotService}
import cats.data.Kleisli
import cats.effect.IO
import io.circe.{Decoder, Encoder}
import io.circe.generic.semiauto.*
import io.circe.syntax.*
import org.http4s.*
import org.http4s.circe.*
import org.http4s.dsl.io.*

object PublishRoutes:
  import RouteHelpers.*

  given Encoder[PublishStatus] = deriveEncoder
  final case class PauseBody(paused: Boolean)
  given Decoder[PauseBody] = deriveDecoder

  def apply(publisher: PublishService, snapshots: SnapshotService): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case GET -> Root / "api" / "publish" =>
      publisher.status.flatMap(s => Ok(s.asJson))

    case POST -> Root / "api" / "publish" / "now" =>
      publisher.publishNow.flatMap(s => Ok(s.asJson))

    case req @ PUT -> Root / "api" / "publish" / "paused" =>
      withBody[PauseBody](req, "Send {\"paused\": true}")(b =>
        publisher.setPaused(b.paused).flatMap(s => Ok(s.asJson))
      )

    // The exact JSON the public site will receive, for checking what is published.
    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "snapshot" =>
      snapshots.build(tid).flatMap(option(_, s"Tournament $tid"))

  /** After any successful change through the API, schedule a publish. */
  def markChanges(publisher: PublishService)(routes: HttpRoutes[IO]): HttpRoutes[IO] =
    Kleisli { (req: Request[IO]) =>
      routes(req).semiflatTap { resp =>
        val changed = req.method != Method.GET && resp.status.isSuccess &&
          req.uri.path.renderString.startsWith("/api/") && !req.uri.path.renderString
            .startsWith("/api/publish")
        if changed then publisher.markChanged else IO.unit
      }
    }
