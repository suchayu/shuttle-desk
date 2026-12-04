package badminton.service

import badminton.importer.PartnerStatus
import cats.effect.IO
import cats.syntax.all.*
import io.circe.Json
import io.circe.syntax.*

import badminton.domain.Tournament

import java.time.{Instant, LocalDate}

/** Builds the public data file for one tournament (data/t/<id>.json) that the public website reads.
  *
  * Only public information goes in: names, clubs, draws, results, courts and standings. Never emails, phone
  * numbers, birth dates, addresses, seeds or skill levels (CLAUDE.md). SnapshotSuite checks this.
  */
final class SnapshotService(tournaments: TournamentService, imports: ImportService, draws: DrawService):

  private def side(s: Option[SideView]): Json =
    s.fold(Json.Null)(v => Json.obj("names" -> v.names.asJson, "clubs" -> v.clubs.asJson))

  private def games(gs: List[(Int, Int)]): Json = gs.map((a, b) => List(a, b)).asJson

  private def publicNote(note: String): String = if note == "Bye" then note else ""

  def matchJson(m: MatchView): Json = Json.obj(
    "id" -> m.id.asJson,
    "event" -> m.eventCode.asJson,
    "eventName" -> m.eventName.asJson,
    "code" -> m.code.asJson,
    "stage" -> m.stage.asJson,
    "round" -> m.round.asJson,
    "position" -> m.position.asJson,
    "label" -> m.label.asJson,
    "routeNote" -> m.routeNote.asJson,
    "a" -> side(m.a),
    "b" -> side(m.b),
    // Only "Bye" is published: places still to be decided stay blank on the website, so the admin can
    // adjust the draw without the public expecting "Winner of R1-3" or "Loser of A2-1".
    "aNote" -> publicNote(m.aNote).asJson,
    "bNote" -> publicNote(m.bNote).asJson,
    "status" -> m.status.asJson,
    "games" -> games(m.games),
    "winner" -> m.winner.asJson,
    "walkover" -> m.walkover.asJson,
    "court" -> m.court.asJson,
    "calledAt" -> m.calledAt.asJson,
    "finishedAt" -> m.finishedAt.asJson
  )

  def build(tid: Long): IO[Option[Json]] =
    tournaments.get(tid).flatMap {
      case None => IO.pure(None)
      case Some(t) =>
        for
          events <- tournaments.events(tid).map(_.getOrElse(Nil))
          entries <- imports.entries(tid).map(_.getOrElse(Nil))
          eventDraws <- events.traverse(e => draws.eventDraw(e.id))
          desk <- draws.desk(tid)
        yield
          val allMatches = eventDraws.flatten.flatMap(_.matches)
          val eventsJson = events.zip(eventDraws).map { (e, d) =>
            val es = entries
              .find(_.eventId == e.id)
              .map(_.entries)
              .getOrElse(Nil)
              .filter(v => !v.row.hidden && !v.row.withdrawn)
            val ms = d.map(_.matches).getOrElse(Nil)
            val countable = ms.filter(m => m.status != "Bye" && m.status != "Void")
            val status =
              if countable.isEmpty then "Not started"
              else if countable.forall(_.status == "Done") then "Finished"
              else if countable.exists(m => m.status == "Done" || m.status == "OnCourt") then "In progress"
              else "Draw ready"
            Json.obj(
              "code" -> e.code.asJson,
              "name" -> e.name.asJson,
              "ageGroup" -> e.ageGroup.toString.asJson,
              "discipline" -> e.discipline.toString.asJson,
              "format" -> d.map(_.plannedFormat).asJson,
              "scoring" -> d
                .map(v => if v.plannedFormat == "RoundRobin" then v.roundRobinFormat else v.flightFormat)
                .map(_.description)
                .getOrElse("")
                .asJson,
              "status" -> status.asJson,
              "day" -> e.playDate.asJson,
              "maxEntries" -> e.maxEntries.asJson,
              "entries" -> es.map { v =>
                Json.obj(
                  "order" -> v.row.regOrder.asJson,
                  "names" -> v.row.names.asJson,
                  "clubs" -> v.row.clubs.asJson,
                  "partner" -> (v.row.partnerStatus match
                    case PartnerStatus.Unregistered => "unregistered"
                    case PartnerStatus.Requested    => "requested"
                    case _                          => "confirmed"
                  ).asJson,
                  "waitList" -> v.waitList.asJson
                )
              }.asJson,
              "matches" -> ms.map(matchJson).asJson,
              "standings" -> d
                .map(_.standings)
                .getOrElse(Nil)
                .map { s =>
                  Json.obj(
                    "rank" -> s.rank.asJson,
                    "names" -> s.entry.names.asJson,
                    "clubs" -> s.entry.clubs.asJson,
                    "played" -> s.played.asJson,
                    "won" -> s.won.asJson,
                    "lost" -> s.lost.asJson,
                    "pointsFor" -> s.pointsFor.asJson,
                    "pointsAgainst" -> s.pointsAgainst.asJson
                  )
                }
                .asJson,
              "flights" -> d
                .map(_.flights)
                .getOrElse(Nil)
                .map(f =>
                  Json.obj(
                    "flight" -> f.flight.asJson,
                    "champion" -> side(f.champion),
                    "runnerUp" -> side(f.runnerUp),
                    "third" -> side(f.third)
                  )
                )
                .asJson
            )
          }
          val played = allMatches.count(_.status == "Done")
          val total = allMatches.count(m => m.status != "Bye" && m.status != "Void")
          val players = entries
            .flatMap(_.entries)
            .filter(v => !v.row.hidden && !v.row.withdrawn)
            .flatMap(_.row.playerIds)
            .distinct
            .size
          Some(
            Json.obj(
              "generatedAt" -> Instant.now().asJson,
              "tournament" -> Json
                .obj(
                  "name" -> t.name.asJson,
                  "startDate" -> t.startDate.asJson,
                  "endDate" -> t.endDate.asJson,
                  "venue" -> t.venue.asJson
                ),
              "stats" -> Json.obj(
                "played" -> played.asJson,
                "total" -> total.asJson,
                "players" -> players.asJson,
                "onCourt" -> allMatches.count(_.status == "OnCourt").asJson
              ),
              "courts" -> desk
                .map(_.courts)
                .getOrElse(Nil)
                .map(c =>
                  Json.obj(
                    "court" -> c.court.asJson,
                    "off" -> c.off.asJson,
                    "match" -> c.current.map(matchJson).asJson
                  )
                )
                .asJson,
              "upNext" -> desk
                .map(_.queue)
                .getOrElse(Nil)
                .filterNot(_.later)
                .take(8)
                .map(q => matchJson(q.matchView))
                .asJson,
              // The venue court screen shows each new call this long.
              "screen" -> Json.obj("announceSeconds" -> desk.map(_.announceSeconds).getOrElse(30).asJson),
              "recent" -> desk.map(_.recent).getOrElse(Nil).take(10).map(matchJson).asJson,
              "events" -> eventsJson.asJson
            )
          )
    }

object SnapshotService:

  /** "today" on any day from start to end, otherwise "upcoming" or "past", relative to the laptop's date. */
  def when(t: Tournament, today: LocalDate): String =
    if t.includes(today) then "today" else if t.startDate.isAfter(today) then "upcoming" else "past"

  /** The tournament the website opens on: one running today, else the next upcoming one, else the most
    * recent.
    */
  def defaultTournament(ts: List[Tournament], today: LocalDate): Option[Tournament] =
    ts.find(_.includes(today))
      .orElse(ts.filter(_.startDate.isAfter(today)).minByOption(_.startDate))
      .orElse(ts.maxByOption(_.startDate))

  /** data/tournaments.json: the list for the public website's tournament picker (newest first). */
  def index(ts: List[Tournament], today: LocalDate): Json =
    Json.obj(
      "generatedAt" -> Instant.now().asJson,
      "defaultId" -> defaultTournament(ts, today).map(_.id).asJson,
      "tournaments" -> ts
        .sortBy(t => (t.startDate, t.id))
        .reverse
        .map { t =>
          Json.obj(
            "id" -> t.id.asJson,
            "name" -> t.name.asJson,
            "startDate" -> t.startDate.asJson,
            "endDate" -> t.endDate.asJson,
            "venue" -> t.venue.asJson,
            "when" -> when(t, today).asJson
          )
        }
        .asJson
    )
