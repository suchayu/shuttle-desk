package badminton.http

import cats.effect.IO
import fs2.io.file.{Files, Path}
import org.http4s.*
import org.http4s.dsl.io.*

/** Serves the built admin app (frontend/dist/admin/browser) so the laptop only runs one program. Unknown
  * paths fall back to index.html for Angular's router.
  */
object StaticRoutes:
  def apply(dir: Path): HttpRoutes[IO] = HttpRoutes.of[IO]:
    case req @ GET -> path if !path.renderString.startsWith("/api") =>
      val rel = path.segments.map(_.decoded()).filterNot(s => s == ".." || s.isEmpty)
      val file = rel.foldLeft(dir)(_ / _)
      Files[IO].isRegularFile(file).flatMap { exists =>
        val target = if exists then file else dir / "index.html"
        StaticFile
          .fromPath(target, Some(req))
          .getOrElseF(NotFound("Admin app not built. Run: npx ng build admin"))
      }
