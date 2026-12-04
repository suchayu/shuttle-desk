ThisBuild / scalaVersion := "3.10.1"
ThisBuild / organization := "org.sporting2impact"

val http4sVersion = "0.23.39"
val circeVersion = "0.14.17"
val doobieVersion = "1.0.0-RC12"
val flywayVersion = "13.13.0"
val testcontainersVersion = "0.44.1"

lazy val root = (project in file("."))
  .settings(
    name := "badminton-backend",
    scalacOptions ++= Seq("-deprecation", "-feature", "-unchecked", "-Wunused:all"),
    libraryDependencies ++= Seq(
      "org.http4s" %% "http4s-ember-server" % http4sVersion,
      "org.http4s" %% "http4s-dsl" % http4sVersion,
      "org.http4s" %% "http4s-circe" % http4sVersion,
      "io.circe" %% "circe-generic" % circeVersion,
      "io.circe" %% "circe-parser" % circeVersion,
      "org.tpolecat" %% "doobie-core" % doobieVersion,
      "org.tpolecat" %% "doobie-postgres" % doobieVersion,
      "org.tpolecat" %% "doobie-hikari" % doobieVersion,
      "org.flywaydb" % "flyway-core" % flywayVersion,
      "org.flywaydb" % "flyway-database-postgresql" % flywayVersion,
      "org.postgresql" % "postgresql" % "42.7.15",
      "ch.qos.logback" % "logback-classic" % "1.6.8",
      "org.scalameta" %% "munit" % "1.3.6" % Test,
      "org.typelevel" %% "munit-cats-effect" % "2.2.1" % Test,
      "com.dimafeng" %% "testcontainers-scala-munit" % testcontainersVersion % Test,
      "com.dimafeng" %% "testcontainers-scala-postgresql" % testcontainersVersion % Test
    ),
    // Database tests start a PostgreSQL container; run them one suite at a time.
    Test / parallelExecution := false,
    Test / fork := true,
    run / fork := true
  )
