package badminton.http

import badminton.domain.*
import badminton.http.ApiJson.{*, given}
import badminton.service.*
import cats.effect.IO
import io.circe.{Decoder, Encoder}
import io.circe.syntax.*
import org.http4s.*
import org.http4s.circe.*
import org.http4s.dsl.io.*

/** Shared helpers for the route files. */
object RouteHelpers:
  def error(status: Status, msg: String): IO[Response[IO]] =
    IO.pure(Response[IO](status).withEntity(ErrorBody(msg).asJson))

  def notFound(what: String): IO[Response[IO]] = error(Status.NotFound, s"$what not found")

  /** Reads a JSON body, answering 400 with a readable message when it is malformed. */
  def withBody[A: Decoder](req: Request[IO], hint: String)(f: A => IO[Response[IO]]): IO[Response[IO]] =
    req.attemptAs[A](using jsonOf[IO, A]).foldF(_ => error(Status.BadRequest, hint), f)

  /** Left -> 400 with the message; Right -> 200 with the value. */
  def result[A: Encoder](r: Either[String, A]): IO[Response[IO]] =
    r.fold(error(Status.BadRequest, _), a => Ok(a.asJson))

  def option[A: Encoder](o: Option[A], what: String): IO[Response[IO]] =
    o.fold(notFound(what))(a => Ok(a.asJson))

object FileNameParam extends OptionalQueryParamDecoderMatcher[String]("file")

object Routes:
  import RouteHelpers.*

  def apply(tournaments: TournamentService, imports: ImportService): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case GET -> Root / "api" / "health" =>
      Ok(Map("status" -> "ok").asJson)

    // ---- tournaments ----
    case GET -> Root / "api" / "tournaments" =>
      tournaments.list.flatMap(ts => Ok(ts.asJson))

    case req @ POST -> Root / "api" / "tournaments" =>
      withBody[NewTournament](
        req,
        "Send a JSON body with \"name\", \"startDate\" and \"endDate\" (YYYY-MM-DD)"
      ) { input =>
        tournaments.create(input).flatMap {
          case Left(err) => error(Status.BadRequest, err)
          case Right(t)  => Created(t.asJson)
        }
      }

    case GET -> Root / "api" / "tournaments" / LongVar(id) =>
      tournaments.get(id).flatMap(option(_, s"Tournament $id"))

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(id) =>
      withBody[NewTournament](req, "Send {\"name\", \"startDate\", \"endDate\" (YYYY-MM-DD), \"venue\"}") {
        input =>
          tournaments.update(id, input).flatMap {
            case Left(err)      => error(Status.BadRequest, err)
            case Right(None)    => notFound(s"Tournament $id")
            case Right(Some(t)) => Ok(t.asJson)
          }
      }

    // Deletes the tournament and everything in it; the admin app asks the user to type its name first.
    case DELETE -> Root / "api" / "tournaments" / LongVar(id) :? ConfirmParam(confirm) =>
      if !confirm.contains(true) then
        error(Status.BadRequest, "Deleting a tournament removes all its data. Send ?confirm=true.")
      else
        tournaments.delete(id).flatMap {
          case true  => Ok(Map("deleted" -> id).asJson)
          case false => notFound(s"Tournament $id")
        }

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(id) / "website" =>
      withBody[WebsiteBody](req, "Send {\"show\": true}") { b =>
        tournaments.setShowOnWebsite(id, b.show).flatMap(option(_, s"Tournament $id"))
      }

    case GET -> Root / "api" / "tournaments" / LongVar(id) / "events" =>
      tournaments.events(id).flatMap(option(_, s"Tournament $id"))

    // ---- registration import ----
    case req @ POST -> Root / "api" / "tournaments" / LongVar(id) / "import" :? FileNameParam(file) =>
      req.as[String].flatMap { csv =>
        if csv.length > 5_000_000 then error(Status.PayloadTooLarge, "The file is larger than 5 MB.")
        else imports.importCsv(id, file.getOrElse("registrations.csv"), csv).flatMap(result(_))
      }

    case GET -> Root / "api" / "tournaments" / LongVar(id) / "import" =>
      imports.view(id).flatMap(option(_, s"Tournament $id"))

    case req @ POST -> Root / "api" / "tournaments" / LongVar(id) / "import" / "decisions" =>
      withBody[Decision](req, "Send {\"issueKey\": ..., \"action\": ...}") { d =>
        imports.decide(id, d.issueKey, d.action).flatMap(result(_))
      }

    case req @ DELETE -> Root / "api" / "tournaments" / LongVar(id) / "import" / "decisions" =>
      withBody[Undo](req, "Send {\"issueKey\": ...}") { d =>
        imports.undo(id, d.issueKey).flatMap(result(_))
      }

    case GET -> Root / "api" / "tournaments" / LongVar(id) / "entries" =>
      imports.entries(id).flatMap(option(_, s"Tournament $id"))
