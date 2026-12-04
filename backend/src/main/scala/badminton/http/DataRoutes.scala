package badminton.http

import cats.effect.IO
import fs2.io.file.{Files, Path}
import org.http4s.*
import org.http4s.dsl.io.*
import org.http4s.headers.`Cache-Control`
import org.http4s.CacheDirective.`no-store`

/** Serves the published public data files (data/tournaments.json, data/t/<id>.json) from disk.
  *
  * Used by the local public site (its dev server proxies /data here), so newly published files show up at
  * once. GitHub Pages serves the same files itself.
  */
object DataRoutes:
  def apply(snapshotDir: Path): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case req @ GET -> "data" /: rest =>
      val parts = rest.segments.map(_.decoded()).filterNot(s => s == ".." || s.isEmpty)
      val file = parts.foldLeft(snapshotDir / "data")(_ / _)
      Files[IO].isRegularFile(file).flatMap {
        case false => NotFound("Not published")
        case true =>
          StaticFile
            .fromPath(file, Some(req))
            .map(_.putHeaders(`Cache-Control`(`no-store`)))
            .getOrElseF(NotFound("Not published"))
      }
