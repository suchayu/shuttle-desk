package badminton.http

import badminton.draw.Segment
import badminton.service.*
import cats.effect.IO
import io.circe.*
import io.circe.generic.semiauto.*
import io.circe.syntax.*
import org.http4s.*
import org.http4s.CacheDirective.`no-store`
import org.http4s.dsl.io.*
import org.http4s.headers.{`Cache-Control`, `Content-Type`}

/** JSON for announcements. */
object AnnounceJson:

  given Encoder[AnnounceSettings] = deriveEncoder
  given Encoder[PlayerName] = deriveEncoder
  given Encoder[AnnounceView] = deriveEncoder
  given Encoder[Segment] = Encoder.instance(s =>
    Json.obj("text" -> s.text.asJson, "say" -> s.say.asJson, "clip" -> s.clip.asJson).dropNullValues
  )
  given Encoder[CallSpeech] = deriveEncoder

  final case class SettingsBody(speak: Boolean, clubs: Boolean, twice: Boolean, chime: String)
  final case class RecordingsBody(allowed: Boolean, ackBy: Option[String], confirmed: Option[Boolean])
  final case class PlayerBody(key: String, mode: String, sayAs: Option[String])
  given Decoder[SettingsBody] = deriveDecoder
  given Decoder[RecordingsBody] = deriveDecoder
  given Decoder[PlayerBody] = deriveDecoder

object KeyParam extends QueryParamDecoderMatcher[String]("key")
object ConsentByParam extends QueryParamDecoderMatcher[String]("consentBy")
object RoleParam extends QueryParamDecoderMatcher[String]("role")

/** The admin's Announcements page: settings, how each name is said, recordings. Admin only (laptop). */
object AnnounceRoutes:
  import RouteHelpers.*
  import AnnounceJson.{*, given}

  def apply(announce: AnnounceService): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" =>
      announce.view(tid).flatMap(option(_, s"Tournament $tid"))

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "settings" =>
      withBody[SettingsBody](
        req,
        "Send {\"speak\": true, \"clubs\": false, \"twice\": true, \"chime\": \"tring\"}"
      ) { b =>
        announce.saveSettings(tid, b.speak, b.clubs, b.twice, b.chime).flatMap(result(_))
      }

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "recordings" =>
      withBody[RecordingsBody](
        req,
        "Send {\"allowed\": true, \"ackBy\": \"Your name\", \"confirmed\": true}"
      ) { b =>
        announce
          .setRecordingsAllowed(tid, b.allowed, b.ackBy.getOrElse(""), b.confirmed.getOrElse(false))
          .flatMap(result(_))
      }

    case DELETE -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "recordings" =>
      announce.deleteAllRecordings(tid).flatMap(result(_))

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "player" =>
      withBody[PlayerBody](req, "Send {\"key\": \"anil tran\", \"mode\": \"voice\", \"sayAs\": \"\"}") { b =>
        announce.savePlayer(tid, b.key, b.mode, b.sayAs.getOrElse("")).flatMap(result(_))
      }

    // The recording itself is the request body (e.g. audio/webm from the browser's recorder).
    case req @ POST -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "recording" :?
        KeyParam(key) +& ConsentByParam(by) +& RoleParam(role) =>
      val kind = req.contentType.map(c => s"${c.mediaType.mainType}/${c.mediaType.subType}").getOrElse("")
      req.body.take(badminton.draw.Announce.MaxRecordingBytes.toLong + 1).compile.to(Array).flatMap { bytes =>
        announce.saveRecording(tid, key, bytes, kind, by, role).flatMap(result(_))
      }

    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "recording" :? KeyParam(
          key
        ) =>
      announce.view(tid).flatMap {
        case Some(v) if v.players.exists(p => p.key == key && p.hasRecording) =>
          announce.adminClip(tid, key).flatMap {
            case Some((bytes, kind)) => audio(bytes, kind)
            case None                => notFound("Recording")
          }
        case _ => notFound("Recording")
      }

    case DELETE -> Root / "api" / "tournaments" / LongVar(tid) / "announcements" / "recording" :? KeyParam(
          key
        ) =>
      announce.deleteRecording(tid, key).flatMap(result(_))

  def audio(bytes: Array[Byte], kind: String): IO[Response[IO]] =
    val media = MediaType.parse(kind).getOrElse(MediaType.application.`octet-stream`)
    Ok(bytes).map(_.withContentType(`Content-Type`(media)).putHeaders(`Cache-Control`(`no-store`)))
