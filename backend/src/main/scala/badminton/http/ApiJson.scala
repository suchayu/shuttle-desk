package badminton.http

import badminton.db.ImportSummary
import badminton.domain.*
import badminton.importer.{Issue, IssueAction, PartnerStatus, Severity}
import badminton.service.*
import io.circe.*
import io.circe.generic.semiauto.*
import io.circe.syntax.*

/** JSON codecs for the admin API. Field names are camelCase; enums are their case names. */
object ApiJson:
  private def enumEncoder[A]: Encoder[A] = Encoder.encodeString.contramap(_.toString)

  given Encoder[AgeGroup] = enumEncoder
  given Encoder[Discipline] = enumEncoder
  given Encoder[Gender] = enumEncoder
  given Encoder[Severity] = enumEncoder
  given Encoder[PartnerStatus] = enumEncoder

  given Encoder[Tournament] = deriveEncoder
  given Encoder[Event] = deriveEncoder
  // startDate and endDate (YYYY-MM-DD); endDate defaults to startDate (one day). Venue and minMatches are optional.
  given Decoder[NewTournament] = Decoder.instance { c =>
    for
      name <- c.get[String]("name")
      start <- c.get[java.time.LocalDate]("startDate")
      end <- c.getOrElse[java.time.LocalDate]("endDate")(start)
      venue <- c.getOrElse[String]("venue")("")
      // Absent: leave the minimum as it is; null: clear it; a number: set it.
      minMatches <-
        if c.downField("minMatches").succeeded then c.get[Option[Int]]("minMatches").map(Some(_))
        else Right(None)
    yield NewTournament(name, start, end, venue, minMatches)
  }

  private def enumDecoder[A](values: Array[A]): Decoder[A] =
    Decoder.decodeString.emap(s => values.find(_.toString == s).toRight(s"Unknown value: $s"))
  given Decoder[Discipline] = enumDecoder(Discipline.values)
  given Decoder[Gender] = enumDecoder(Gender.values)

  // ---- events page ----
  given Encoder[EventDef] = Encoder.instance { d =>
    Json.obj(
      "code" -> d.code.asJson,
      "name" -> d.name.asJson,
      "ageGroup" -> d.ageGroup.asJson,
      "discipline" -> d.discipline.asJson,
      "gender" -> d.gender.asJson,
      "maxEntries" -> d.maxEntries.asJson
    )
  }
  given Encoder[EventView] = Encoder.instance { v =>
    v.event.asJson.deepMerge(
      Json.obj(
        "entries" -> v.entries.asJson,
        "drawLocked" -> v.drawLocked.asJson,
        "ageRule" -> v.event.ageRule.describe.asJson
      )
    )
  }
  given Encoder[EventsPage] = deriveEncoder
  given Decoder[CustomEvent] = Decoder.instance { c =>
    for
      name <- c.get[String]("name")
      discipline <- c.get[Discipline]("discipline")
      gender <- c.get[Option[Gender]]("gender")
      minAge <- c.get[Option[Int]]("minAge")
      underAge <- c.get[Option[Int]]("underAge")
      maxEntries <- c.getOrElse[Int]("maxEntries")(EventCatalog.defaultLimit(discipline))
      playDate <- c.get[Option[java.time.LocalDate]]("playDate")
    yield CustomEvent(name, discipline, gender, minAge, underAge, maxEntries, playDate)
  }
  given Decoder[EventChange] = deriveDecoder
  given Encoder[CheckInPlayer] = deriveEncoder
  given Encoder[CheckInList] = deriveEncoder

  /** POST /events body: {"code": "MS"} adds a standard event; otherwise a custom event. */
  final case class AddStandard(code: String)
  given Decoder[AddStandard] = deriveDecoder

  given Encoder[IssueAction] = deriveEncoder
  given Encoder[Issue] = Encoder.instance { i =>
    Json.obj(
      "key" -> i.key.asJson,
      "severity" -> i.severity.asJson,
      "kind" -> i.kind.asJson,
      "where" -> i.where.asJson,
      "message" -> i.message.asJson,
      "actions" -> i.actions.asJson,
      "resolution" -> i.resolution.asJson,
      "resolutionLabel" -> i.resolutionLabel.asJson,
      "open" -> i.open.asJson
    )
  }
  given Encoder[ImportSummary] = deriveEncoder
  given Encoder[ImportView] = deriveEncoder

  given Encoder[EntryView] = Encoder.instance { v =>
    val r = v.row
    Json.obj(
      "id" -> r.id.asJson,
      "names" -> r.names.asJson,
      "clubs" -> r.clubs.asJson,
      "partnerStatus" -> r.partnerStatus.asJson,
      "teamLevel" -> r.teamLevel.asJson,
      "regOrder" -> r.regOrder.asJson,
      "hidden" -> r.hidden.asJson,
      "withdrawn" -> r.withdrawn.asJson,
      "waitList" -> v.waitList.asJson,
      "seed" -> r.seed.asJson,
      "bye" -> r.bye.asJson
    )
  }
  given Encoder[EventEntries] = deriveEncoder

  final case class Decision(issueKey: String, action: String)
  given Decoder[Decision] = deriveDecoder
  final case class Undo(issueKey: String)
  given Decoder[Undo] = deriveDecoder
  final case class WebsiteBody(show: Boolean)
  given Decoder[WebsiteBody] = deriveDecoder

  final case class ErrorBody(error: String)
  given Encoder[ErrorBody] = deriveEncoder
