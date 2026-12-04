package badminton.http

import badminton.http.ApiJson.{*, given}
import badminton.service.*
import cats.effect.IO
import io.circe.Json
import org.http4s.*
import org.http4s.circe.*
import org.http4s.dsl.io.*

import java.time.LocalDate
import scala.util.Try

object ConfirmParam extends OptionalQueryParamDecoderMatcher[Boolean]("confirm")
object DayParam extends OptionalQueryParamDecoderMatcher[String]("day")

/** The admin's Events page (pick and edit events until the start date) and the day's check-in list. */
object EventRoutes:
  import RouteHelpers.*

  def apply(events: EventService): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case GET -> Root / "api" / "tournaments" / LongVar(id) / "events-page" =>
      events.page(id).flatMap(option(_, s"Tournament $id"))

    case req @ POST -> Root / "api" / "tournaments" / LongVar(id) / "events" =>
      req.attemptAs[Json](using jsonOf[IO, Json]).value.flatMap {
        case Left(_) => error(Status.BadRequest, "Send a JSON body.")
        case Right(json) =>
          json.as[AddStandard] match
            case Right(a) => events.addStandard(id, a.code).flatMap(result(_))
            case Left(_) =>
              json.as[CustomEvent] match
                case Right(c) => events.addCustom(id, c).flatMap(result(_))
                case Left(_) =>
                  error(
                    Status.BadRequest,
                    "Send {\"code\"} for a standard event, or {\"name\", \"discipline\", \"gender\", \"minAge\", " +
                      "\"underAge\", \"maxEntries\", \"playDate\"} for a custom one."
                  )
      }

    case req @ PUT -> Root / "api" / "events" / LongVar(id) =>
      withBody[EventChange](
        req,
        "Send {\"maxEntries\", \"playDate\"} (and name/minAge/underAge for custom events)"
      ) { ch =>
        events.update(id, ch).flatMap(result(_))
      }

    case DELETE -> Root / "api" / "events" / LongVar(id) :? ConfirmParam(confirm) =>
      events.remove(id, confirm.getOrElse(false)).flatMap(result(_))

    case GET -> Root / "api" / "tournaments" / LongVar(id) / "checkin" :? DayParam(day) =>
      day.map(d => Try(LocalDate.parse(d)).toOption) match
        case Some(None) => error(Status.BadRequest, "day must be YYYY-MM-DD")
        case parsed     => events.checkIn(id, parsed.flatten).flatMap(option(_, s"Tournament $id"))
