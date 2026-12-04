package badminton.http

import badminton.domain.*
import badminton.service.TournamentService
import cats.effect.{IO, Ref}
import io.circe.Json as J
import io.circe.parser.parse
import munit.CatsEffectSuite
import org.http4s.*
import org.http4s.circe.*
import org.http4s.implicits.*

import java.time.LocalDate

class RoutesSuite extends CatsEffectSuite:

  /** In-memory service so the HTTP layer can be tested without a database. */
  private def fakeService: IO[TournamentService] =
    Ref.of[IO, List[Tournament]](Nil).map { store =>
      new TournamentService:
        def create(input: NewTournament) = NewTournament.validate(input) match
          case Left(e) => IO.pure(Left(e))
          case Right(v) =>
            store
              .modify(ts =>
                (Tournament(ts.size + 1L, v.name, v.startDate, v.endDate, v.venue) :: ts, ts.size + 1L)
              )
              .map(id => Right(Tournament(id, v.name, v.startDate, v.endDate, v.venue)))
        def list = store.get
        def get(id: Long) = store.get.map(_.find(_.id == id))
        def setShowOnWebsite(id: Long, show: Boolean) =
          store.modify(ts =>
            val updated = ts.map(t => if t.id == id then t.copy(showOnWebsite = show) else t)
            (updated, updated.find(_.id == id))
          )
        def update(id: Long, input: NewTournament) = NewTournament.validate(input) match
          case Left(e) => IO.pure(Left(e))
          case Right(v) =>
            store.modify(ts =>
              val updated =
                ts.map(t => if t.id == id then Tournament(id, v.name, v.startDate, v.endDate, v.venue) else t)
              (updated, Right(updated.find(_.id == id)))
            )
        def delete(id: Long) = store.modify(ts => (ts.filterNot(_.id == id), ts.exists(_.id == id)))
        def events(id: Long) = store.get.map(ts =>
          ts.find(_.id == id)
            .map(_ =>
              EventCatalog.all.zipWithIndex.map((e, i) =>
                Event(i + 1L, id, e.code, e.name, e.ageGroup, e.discipline, e.gender, e.maxEntries)
              )
            )
        )
    }

  private def call(req: Request[IO]): IO[(Status, J)] =
    fakeService
      .flatMap(svc => Routes(svc, Stubs.imports).orNotFound.run(req))
      .flatMap(r => r.as[J].map(r.status -> _))

  private def post(body: String) =
    Request[IO](Method.POST, uri"/api/tournaments")
      .withEntity(body)
      .withContentType(
        headers.`Content-Type`(MediaType.application.json)
      )

  test("health check returns ok"):
    call(Request[IO](Method.GET, uri"/api/health")).map { (status, body) =>
      assertEquals(status, Status.Ok)
      assertEquals(body, parse("""{"status":"ok"}""").toOption.get)
    }

  test("creating a tournament returns 201 with the trimmed name"):
    call(post("""{"name":"  Red Cross Charity 2026 ","startDate":"2026-05-16"}""")).map { (status, body) =>
      assertEquals(status, Status.Created)
      assertEquals(body.hcursor.get[String]("name"), Right("Red Cross Charity 2026"))
      assertEquals(body.hcursor.get[LocalDate]("startDate"), Right(LocalDate.of(2026, 5, 16)))
    }

  test("a blank tournament name is rejected with 400"):
    call(post("""{"name":"   ","startDate":"2026-05-16"}""")).map { (status, body) =>
      assertEquals(status, Status.BadRequest)
      assertEquals(body.hcursor.get[String]("error"), Right("Tournament name is required"))
    }

  test("a malformed date is rejected with 400"):
    call(post("""{"name":"Test","startDate":"16/05/2026"}""")).map((status, _) =>
      assertEquals(status, Status.BadRequest)
    )

  test("the venue is optional and is returned trimmed"):
    call(post("""{"name":"Test","startDate":"2026-05-16","venue":"  Howard County Gym "}""")).map {
      (status, body) =>
        assertEquals(status, Status.Created)
        assertEquals(body.hcursor.get[String]("venue"), Right("Howard County Gym"))
    }

  test("updating an unknown tournament returns 404"):
    val req = Request[IO](Method.PUT, uri"/api/tournaments/99")
      .withEntity("""{"name":"X","startDate":"2026-05-16","venue":"Gym"}""")
      .withContentType(headers.`Content-Type`(MediaType.application.json))
    call(req).map((status, _) => assertEquals(status, Status.NotFound))

  test("events for an unknown tournament return 404"):
    call(Request[IO](Method.GET, uri"/api/tournaments/99/events")).map((status, _) =>
      assertEquals(status, Status.NotFound)
    )

  test("deleting a tournament needs confirm=true; an unknown one returns 404"):
    for
      (unconfirmed, _) <- call(Request[IO](Method.DELETE, uri"/api/tournaments/1"))
      (unknown, _) <- call(Request[IO](Method.DELETE, uri"/api/tournaments/99?confirm=true"))
    yield
      assertEquals(unconfirmed, Status.BadRequest)
      assertEquals(unknown, Status.NotFound)
