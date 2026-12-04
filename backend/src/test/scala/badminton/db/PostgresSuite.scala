package badminton.db

import cats.effect.IO
import com.dimafeng.testcontainers.PostgreSQLContainer
import com.dimafeng.testcontainers.munit.TestContainerForAll
import doobie.Transactor
import munit.CatsEffectSuite
import org.flywaydb.core.Flyway
import org.testcontainers.utility.DockerImageName

/** Base for repository tests: a throwaway PostgreSQL 17 (needs Docker running), migrated by Flyway. */
trait PostgresSuite extends CatsEffectSuite with TestContainerForAll:
  override val containerDef: PostgreSQLContainer.Def =
    PostgreSQLContainer.Def(DockerImageName.parse("postgres:17"))

  override def afterContainersStart(c: PostgreSQLContainer): Unit =
    Flyway.configure().dataSource(c.jdbcUrl, c.username, c.password).cleanDisabled(false).load().migrate()

  def withXa[A](f: Transactor[IO] => IO[A]): IO[A] =
    withContainers { c =>
      f(Transactor.fromDriverManager[IO]("org.postgresql.Driver", c.jdbcUrl, c.username, c.password, None))
    }
