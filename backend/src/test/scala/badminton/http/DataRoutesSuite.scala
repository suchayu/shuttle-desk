package badminton.http

import cats.effect.IO
import munit.CatsEffectSuite
import org.http4s.*
import org.http4s.implicits.*

import java.nio.file.Files

class DataRoutesSuite extends CatsEffectSuite:
  private val dir = Files.createTempDirectory("site-data")
  Files.createDirectories(dir.resolve("data").resolve("t"))
  Files.writeString(dir.resolve("data").resolve("t").resolve("1.json"), """{"tournament":{"name":"Cup"}}""")
  Files.writeString(dir.resolve("secret.txt"), "not public")
  private val routes = DataRoutes(fs2.io.file.Path.fromNioPath(dir)).orNotFound

  private def get(path: String) = routes.run(Request[IO](Method.GET, Uri.unsafeFromString(path)))

  test("serves a published file, never cached"):
    get("/data/t/1.json").flatMap { r =>
      assertEquals(r.status, Status.Ok)
      assert(
        r.headers.get[headers.`Cache-Control`].exists(_.values.toList.contains(CacheDirective.`no-store`))
      )
      r.as[String].map(body => assert(body.contains("Cup")))
    }

  test("a file published after start is served straight away"):
    Files.writeString(dir.resolve("data").resolve("t").resolve("2.json"), """{"new":true}""")
    get("/data/t/2.json").map(r => assertEquals(r.status, Status.Ok))

  test("missing files are 404 and paths cannot leave the data folder"):
    for
      missing <- get("/data/t/99.json")
      escape <- get("/data/../secret.txt")
    yield
      assertEquals(missing.status, Status.NotFound)
      assertEquals(escape.status, Status.NotFound)
