package badminton.service

import badminton.db.TournamentRepo
import badminton.domain.*
import cats.effect.IO
import cats.syntax.all.*
import doobie.Transactor
import doobie.implicits.*

trait TournamentService:
  def create(input: NewTournament): IO[Either[String, Tournament]]
  def list: IO[List[Tournament]]
  def get(id: Long): IO[Option[Tournament]]

  /** Changes name, dates or venue, then re-checks the registrations (ages depend on the dates). Left =
    * validation message; Right(None) = not found.
    */
  def update(id: Long, input: NewTournament): IO[Either[String, Option[Tournament]]]

  /** Lists or hides the tournament in the public website's tournament picker. None = not found. */
  def setShowOnWebsite(id: Long, show: Boolean): IO[Option[Tournament]]

  /** Deletes the tournament with everything in it (events, registrations, draws, results, change log). False
    * when it does not exist.
    */
  def delete(id: Long): IO[Boolean]

  /** None when the tournament does not exist. */
  def events(tournamentId: Long): IO[Option[List[Event]]]

object TournamentService:
  /** @param refresh re-applies the registration rules after the dates change (ImportService.refresh) */
  def apply(xa: Transactor[IO], refresh: Long => IO[Unit] = _ => IO.unit): TournamentService =
    new TournamentService:
      def create(input: NewTournament): IO[Either[String, Tournament]] =
        NewTournament.validate(input) match
          case Left(err)    => IO.pure(Left(err))
          case Right(valid) => TournamentRepo.create(valid).transact(xa).map(Right(_))

      def list: IO[List[Tournament]] = TournamentRepo.list.transact(xa)

      def get(id: Long): IO[Option[Tournament]] = TournamentRepo.find(id).transact(xa)

      def update(id: Long, input: NewTournament): IO[Either[String, Option[Tournament]]] =
        NewTournament.validate(input) match
          case Left(err)    => IO.pure(Left(err))
          case Right(valid) =>
            // Event days outside the new dates are cleared so the admin can set them again.
            (TournamentRepo.clearDaysOutside(id, valid.startDate, valid.endDate) *>
              TournamentRepo
                .update(id, valid)).transact(xa).flatTap(t => refresh(id).whenA(t.isDefined)).map(Right(_))

      def delete(id: Long): IO[Boolean] = TournamentRepo.delete(id).transact(xa)

      def setShowOnWebsite(id: Long, show: Boolean): IO[Option[Tournament]] =
        TournamentRepo.setShowOnWebsite(id, show).transact(xa)

      def events(tournamentId: Long): IO[Option[List[Event]]] =
        (for
          t <- TournamentRepo.find(tournamentId)
          es <- TournamentRepo.events(tournamentId)
        yield t.map(_ => es)).transact(xa)
