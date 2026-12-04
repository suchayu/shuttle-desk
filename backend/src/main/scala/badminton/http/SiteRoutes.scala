package badminton.http

import badminton.service.{AnnounceService, DrawService, MatchView, SnapshotService, TournamentService}
import badminton.http.AnnounceJson.given
import cats.effect.IO
import fs2.io.file.{Files, Path}
import io.circe.Json
import io.circe.syntax.*
import org.http4s.*
import org.http4s.CacheDirective.`no-store`
import org.http4s.circe.*
import org.http4s.dsl.io.*
import org.http4s.implicits.*
import org.http4s.headers.{`Cache-Control`, `Content-Type`, Location}

import java.time.{LocalDate, ZoneId}

/** The public site served by the laptop at /site/, for the venue court screen (CLAUDE.md).
  *
  * Its data is built live from the database (not the batched website files), so a new call shows on the
  * screen within seconds and it keeps working without internet. Every tournament is listed, whether or not it
  * is on the website. Read-only: nothing here changes data, so it is also what the optional LAN screen server
  * serves.
  *
  * Spoken calls: each tournament file here also carries "speech" (settings and the call text for matches on
  * court). It is added only here, never to the website files. A player's recording is served only while their
  * match is on court, addressed by their place in that call (data/t/<id>/voice/<match id>/<n>).
  */
object SiteRoutes:
  def apply(
      publicDir: Path,
      tournaments: TournamentService,
      snapshots: SnapshotService,
      draws: DrawService,
      announce: AnnounceService
  ): HttpRoutes[IO] =
    def noStore(r: Response[IO]) = r.putHeaders(`Cache-Control`(`no-store`))
    def onCourt(tid: Long): IO[List[(Int, MatchView)]] =
      draws.desk(tid).map(_.toList.flatMap(_.courts.flatMap(c => c.current.map(c.court -> _))))
    def speech(tid: Long): IO[Json] =
      onCourt(tid).flatMap(announce.speech(tid, _)).map { (s, calls) =>
        Json.obj(
          "speak" -> s.speak.asJson,
          "twice" -> s.twice.asJson,
          "chime" -> s.chime.asJson,
          "calls" -> Json.fromFields(calls.map((id, c) => id.toString -> c.asJson))
        )
      }
    HttpRoutes.of[IO]:
      case GET -> Root / "site" => IO.pure(Response[IO](Status.Found).putHeaders(Location(uri"/site/")))

      case GET -> Root / "site" / "data" / "tournaments.json" =>
        for
          ts <- tournaments.list
          today <- IO.realTimeInstant.map(i => LocalDate.ofInstant(i, ZoneId.systemDefault()))
          r <- Ok(SnapshotService.index(ts, today))
        yield noStore(r)

      case GET -> Root / "site" / "data" / "t" / file if file.endsWith(".json") =>
        file.stripSuffix(".json").toLongOption match
          case None => NotFound("Not found")
          case Some(id) =>
            snapshots.build(id).flatMap {
              case Some(json) =>
                speech(id).flatMap(sp => Ok(json.deepMerge(Json.obj("speech" -> sp)))).map(noStore)
              case None => NotFound("Not found")
            }

      case GET -> Root / "site" / "data" / "t" / LongVar(tid) / "voice" / LongVar(matchId) / IntVar(n) =>
        onCourt(tid).flatMap(announce.clip(tid, matchId, n, _)).flatMap {
          case Some((bytes, kind)) => AnnounceRoutes.audio(bytes, kind)
          case None                => NotFound("Not found")
        }

      case req @ GET -> "site" /: rest =>
        val parts = rest.segments.map(_.decoded()).filterNot(s => s == ".." || s.isEmpty)
        val file = parts.foldLeft(publicDir)(_ / _)
        Files[IO].isRegularFile(file).flatMap {
          case true if parts.nonEmpty && parts.last != "index.html" =>
            StaticFile.fromPath(file, Some(req)).getOrElseF(NotFound("Not found"))
          case _ =>
            // index.html with its base href pointed at /site/, so scripts and data/ load from here.
            Files[IO].isRegularFile(publicDir / "index.html").flatMap {
              case false => NotFound("Public site not built. Run: npx ng build public")
              case true =>
                Files[IO].readUtf8(publicDir / "index.html").compile.string.flatMap { html =>
                  val fixed = html.replaceFirst("""<base href="[^"]*"\s*/?>""", """<base href="/site/">""")
                  Ok(fixed).map(r =>
                    noStore(r.withContentType(`Content-Type`(MediaType.text.html, Charset.`UTF-8`)))
                  )
                }
            }
        }
