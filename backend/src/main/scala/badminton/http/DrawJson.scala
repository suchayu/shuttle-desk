package badminton.http

import badminton.draw.Side
import badminton.service.*
import io.circe.*
import io.circe.generic.semiauto.*
import io.circe.syntax.*

/** JSON for draws, the results desk and draw edits. Games are [[21, 18], [21, 15]]. */
object DrawJson:
  import ApiJson.given

  given Encoder[(Int, Int)] = Encoder.instance((a, b) => Json.arr(a.asJson, b.asJson))
  given Encoder[SideView] = deriveEncoder
  given Encoder[FormatView] = deriveEncoder
  given Encoder[MatchView] = deriveEncoder
  given Encoder[StandingView] = deriveEncoder
  given Encoder[FlightResult] = deriveEncoder
  given Encoder[SeedEntry] = deriveEncoder
  given Encoder[PreviewPair] = deriveEncoder
  given Encoder[DrawSummary] = deriveEncoder
  given Encoder[EventDrawView] = deriveEncoder
  given Encoder[CourtView] = deriveEncoder
  given Encoder[RestNote] = deriveEncoder
  given Encoder[QueueItem] =
    Encoder.instance(q =>
      Json.obj(
        "match" -> q.matchView.asJson,
        "busy" -> q.busy.asJson,
        "resting" -> q.resting.asJson,
        "later" -> q.later.asJson
      )
    )
  given Encoder[DeskView] = deriveEncoder
  given Encoder[ChangeView] = deriveEncoder

  private val gamesDecoder: Decoder[List[(Int, Int)]] =
    Decoder.decodeList(using Decoder.decodeList[Int]).emap { gs =>
      gs.traverseOption.toRight("Each game must be [points, points].")
    }
  extension (gs: List[List[Int]])
    private def traverseOption: Option[List[(Int, Int)]] =
      val pairs = gs.collect { case List(a, b) => (a, b) }
      Option.when(pairs.size == gs.size)(pairs)

  given Decoder[Side] =
    Decoder.decodeString.emap(s => Side.values.find(_.toString == s).toRight("side must be A or B"))

  final case class SeedingBody(order: List[Long], byes: List[Long])
  final case class FormatBody(games: Int, points: Int, extension: Boolean)
  final case class CallBody(court: Int)
  final case class GamesBody(games: List[(Int, Int)])
  final case class CorrectBody(games: List[(Int, Int)], reason: String)
  final case class WalkoverBody(winner: Side, reason: String)
  final case class SwapBody(matchA: Long, sideA: Side, matchB: Long, sideB: Side, reason: String)
  final case class ReplaceBody(side: Side, entryId: Long, reason: String)
  final case class SideReasonBody(side: Side, reason: String)
  final case class ReasonBody(reason: String)
  final case class CourtsBody(count: Int)
  final case class CourtOffBody(off: Boolean)
  final case class RestBody(playerId: Long, readyNow: Boolean, minutes: Option[Int])
  final case class DeskSettingsBody(restAdultMinutes: Int, restJuniorMinutes: Int, announceSeconds: Int)
  final case class RestoreBody(reason: String, undoWalkovers: Option[Boolean])

  given Decoder[SeedingBody] = deriveDecoder
  given Decoder[FormatBody] = deriveDecoder
  given Decoder[CallBody] = deriveDecoder
  given Decoder[GamesBody] = Decoder.forProduct1("games")(GamesBody.apply)(using gamesDecoder)
  given Decoder[CorrectBody] =
    Decoder.forProduct2("games", "reason")(CorrectBody.apply)(using gamesDecoder, Decoder.decodeString)
  given Decoder[WalkoverBody] = deriveDecoder
  given Decoder[SwapBody] = deriveDecoder
  given Decoder[ReplaceBody] = deriveDecoder
  given Decoder[SideReasonBody] = deriveDecoder
  given Decoder[ReasonBody] = deriveDecoder
  given Decoder[CourtsBody] = deriveDecoder
  given Decoder[CourtOffBody] = deriveDecoder
  given Decoder[RestBody] = deriveDecoder
  given Decoder[DeskSettingsBody] = deriveDecoder
  given Decoder[RestoreBody] = deriveDecoder
