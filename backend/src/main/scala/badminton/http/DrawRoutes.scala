package badminton.http

import badminton.draw.ScoreFormat
import badminton.http.DrawJson.{*, given}
import badminton.service.DrawService
import cats.effect.IO
import io.circe.syntax.*
import org.http4s.*
import org.http4s.circe.*
import org.http4s.dsl.io.*

object IdsParam extends OptionalQueryParamDecoderMatcher[String]("ids")

/** Draws, the results desk and draw edits. */
object DrawRoutes:
  import RouteHelpers.*

  private val gamesHint = "Send {\"games\": [[21, 18], [21, 15]]}"

  def apply(draws: DrawService): HttpRoutes[IO] = HttpRoutes.of[IO]:
    // ---- draws ----
    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "draws" =>
      draws.summaries(tid).flatMap(option(_, s"Tournament $tid"))

    case GET -> Root / "api" / "events" / LongVar(eid) / "draw" =>
      draws.eventDraw(eid).flatMap(option(_, s"Event $eid"))

    case req @ PUT -> Root / "api" / "events" / LongVar(eid) / "seeding" =>
      withBody[SeedingBody](req, "Send {\"order\": [entry ids], \"byes\": [entry ids]}") { b =>
        draws.saveSeeding(eid, b.order, b.byes.toSet).flatMap(result(_))
      }

    case POST -> Root / "api" / "events" / LongVar(eid) / "seeding" / "auto" =>
      draws.autoSeed(eid).flatMap(result(_))

    case req @ PUT -> Root / "api" / "events" / LongVar(eid) / "format" =>
      withBody[FormatBody](req, "Send {\"games\": 1|3, \"points\": 21, \"extension\": true}") { b =>
        if b.games != 1 && b.games != 3 then error(Status.BadRequest, "Games per match must be 1 or 3.")
        else if b.points < 5 || b.points > 50 then error(Status.BadRequest, "Points per game must be 5–50.")
        else draws.setFormat(eid, ScoreFormat(b.games, b.points, b.extension)).flatMap(result(_))
      }

    case POST -> Root / "api" / "events" / LongVar(eid) / "lock" =>
      draws.lock(eid).flatMap(result(_))

    case POST -> Root / "api" / "events" / LongVar(eid) / "unlock" =>
      draws.unlock(eid).flatMap(result(_))

    // ---- results desk ----
    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "desk" =>
      draws.desk(tid).flatMap(option(_, s"Tournament $tid"))

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "courts" =>
      withBody[CourtsBody](req, "Send {\"count\": 6}")(b => draws.setCourts(tid, b.count).flatMap(result(_)))

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "courts" / IntVar(court) / "off" =>
      withBody[CourtOffBody](req, "Send {\"off\": true}")(b =>
        draws.setCourtOff(tid, court, b.off).flatMap(result(_))
      )

    case req @ POST -> Root / "api" / "tournaments" / LongVar(tid) / "rest" =>
      withBody[RestBody](
        req,
        "Send {\"playerId\": 12, \"readyNow\": true} or {\"playerId\": 12, \"readyNow\": false, \"minutes\": 10}"
      ) { b =>
        draws.adjustRest(tid, b.playerId, b.readyNow, b.minutes.getOrElse(10)).flatMap(result(_))
      }

    case req @ PUT -> Root / "api" / "tournaments" / LongVar(tid) / "desk-settings" =>
      withBody[DeskSettingsBody](
        req,
        "Send {\"restAdultMinutes\", \"restJuniorMinutes\", \"announceSeconds\"}"
      ) { b =>
        draws
          .setDeskSettings(tid, b.restAdultMinutes, b.restJuniorMinutes, b.announceSeconds)
          .flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "move" =>
      withBody[CallBody](req, "Send {\"court\": 3}")(b => draws.moveCourt(mid, b.court).flatMap(result(_)))

    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "matches" :? IdsParam(ids) =>
      ids match
        case None => draws.allMatches(tid).flatMap(ms => Ok(ms.asJson))
        case Some(s) =>
          val parsed = s.split(",").toList.flatMap(_.trim.toLongOption)
          draws.matches(tid, parsed).flatMap(ms => Ok(ms.asJson))

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "call" =>
      withBody[CallBody](req, "Send {\"court\": 3}")(b => draws.call(mid, b.court).flatMap(result(_)))

    case POST -> Root / "api" / "matches" / LongVar(mid) / "uncall" =>
      draws.uncall(mid).flatMap(result(_))

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "result" =>
      withBody[GamesBody](req, gamesHint)(b => draws.result(mid, b.games).flatMap(result(_)))

    // ---- edits at any time ----
    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "correct" / "preview" =>
      withBody[GamesBody](req, gamesHint)(b => draws.previewCorrection(mid, b.games).flatMap(result(_)))

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "correct" =>
      withBody[CorrectBody](req, "Send {\"games\": [[21, 18], [21, 15]], \"reason\": \"...\"}") { b =>
        draws.correct(mid, b.games, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "walkover" =>
      withBody[WalkoverBody](req, "Send {\"winner\": \"A\" or \"B\", \"reason\": \"...\"}") { b =>
        draws.walkover(mid, b.winner, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "replace" =>
      withBody[ReplaceBody](req, "Send {\"side\": \"A\", \"entryId\": 12, \"reason\": \"...\"}") { b =>
        draws.replace(mid, b.side, b.entryId, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "bye" =>
      withBody[SideReasonBody](
        req,
        "Send {\"side\": \"B\", \"reason\": \"...\"} (the place to leave empty)"
      ) { b =>
        draws.giveBye(mid, b.side, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "restore" =>
      withBody[SideReasonBody](req, "Send {\"side\": \"B\", \"reason\": \"...\"}") { b =>
        draws.restoreSide(mid, b.side, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / "swap" =>
      withBody[SwapBody](req, "Send {\"matchA\", \"sideA\", \"matchB\", \"sideB\", \"reason\"}") { b =>
        draws.swap(b.matchA, b.sideA, b.matchB, b.sideB, b.reason).flatMap {
          case Left(err) => error(Status.BadRequest, err)
          case Right(_)  => Ok(Map("ok" -> true).asJson)
        }
      }

    case POST -> Root / "api" / "matches" / LongVar(mid) / "undo" / "preview" =>
      draws.previewUndo(mid).flatMap(result(_))

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "undo" =>
      withBody[ReasonBody](req, "Send {\"reason\": \"...\"}") { b =>
        draws.undoResult(mid, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "matches" / LongVar(mid) / "original" =>
      withBody[SideReasonBody](req, "Send {\"side\": \"A\", \"reason\": \"...\"}") { b =>
        draws.restoreOriginal(mid, b.side, b.reason).flatMap(result(_))
      }

    case req @ POST -> Root / "api" / "entries" / LongVar(eid) / "restore" =>
      withBody[RestoreBody](req, "Send {\"reason\": \"...\", \"undoWalkovers\": true}") { b =>
        draws.restoreEntry(eid, b.reason, b.undoWalkovers.getOrElse(false)).flatMap {
          case Left(err) => error(Status.BadRequest, err)
          case Right(_)  => Ok(Map("ok" -> true).asJson)
        }
      }

    case req @ POST -> Root / "api" / "entries" / LongVar(eid) / "withdraw" =>
      withBody[ReasonBody](req, "Send {\"reason\": \"...\"}") { b =>
        draws.withdraw(eid, b.reason).flatMap {
          case Left(err) => error(Status.BadRequest, err)
          case Right(_)  => Ok(Map("ok" -> true).asJson)
        }
      }

    case GET -> Root / "api" / "tournaments" / LongVar(tid) / "changes" =>
      draws.changes(tid).flatMap(option(_, s"Tournament $tid"))
