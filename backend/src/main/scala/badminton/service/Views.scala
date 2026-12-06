package badminton.service

import badminton.db.{EntryRow, EventRow, MatchRow}
import badminton.draw.*

import java.time.Instant

final case class SideView(entryId: Long, names: String, clubs: String)

final case class FormatView(
    games: Int,
    points: Int,
    extension: Boolean,
    description: String,
    changeEnds: String
)

object FormatView:
  def of(f: ScoreFormat): FormatView = FormatView(f.games, f.points, f.extension, f.describe, f.changeEnds)

final case class MatchView(
    id: Long,
    eventId: Long,
    eventCode: String,
    eventName: String,
    code: String,
    stage: String,
    round: Int,
    position: Int,
    label: String,
    routeNote: String,
    a: Option[SideView],
    b: Option[SideView],
    aNote: String,
    bNote: String,
    status: String, // Waiting, Ready, OnCourt, Done, Bye, Void
    games: List[(Int, Int)],
    winner: Option[String],
    walkover: Boolean,
    court: Option[Int],
    calledAt: Option[Instant],
    finishedAt: Option[Instant],
    needsReplay: Boolean,
    format: FormatView,
    /** The day the event is played, if set (the desk can filter the queue by day). */
    eventDay: Option[java.time.LocalDate] = None,
    /** Where each place is filled from in the draw ("Loser of R1-4"); empty in round 1. Admin only. */
    aFrom: String = "",
    bFrom: String = "",
    /** The admin gave a bye in this place instead of the player it is filled from (can be undone). */
    aByeSet: Boolean = false,
    bByeSet: Boolean = false,
    /** Admin only: who was in this place before a replacement from the wait list (can be put back). */
    aReplaced: Option[String] = None,
    bReplaced: Option[String] = None,
    /** An empty place waiting for the admin to fill it (real-wins routing: no automatic bye). */
    aOpen: Boolean = false,
    bOpen: Boolean = false,
    /** The admin left this place empty (it can be put back to being filled automatically). */
    aOpenSet: Boolean = false,
    bOpenSet: Boolean = false
):
  def entryIds: Set[Long] = (a.toList ++ b.toList).map(_.entryId).toSet
  def winnerSide: Option[SideView] = winner.flatMap(w => if w == "A" then a else b)
  def loserSide: Option[SideView] = winner.flatMap(w => if w == "A" then b else a)

final case class StandingView(
    rank: Int,
    entry: SideView,
    played: Int,
    won: Int,
    lost: Int,
    pointsFor: Int,
    pointsAgainst: Int
)

final case class FlightResult(
    flight: String,
    champion: Option[SideView],
    runnerUp: Option[SideView],
    /** Winner of the third-place match (Flight A, more than 16 entries). */
    third: Option[SideView] = None
)

/** Turns stored rows into the views the admin and the public pages use. Pure. */
object Views:

  /** The note on an empty place (real-wins routing); admin only, published blank like other undecided places.
    */
  val EmptyPlace = "Empty place"

  def side(e: EntryRow): SideView = SideView(e.id, e.names, e.clubs)

  private def stageLabel(stage: String) = stage match
    case "R1" => "Round 1"
    case "RR" => "Round robin"
    case s    => s"Flight $s"

  def label(m: MatchRow, lastRound: Map[String, Int]): String = m.stage match
    case "R1"                                     => s"Round 1 · Match ${m.position}"
    case "RR"                                     => s"Round robin · Round ${m.round}"
    case _ if m.code == FlightDraw.ThirdPlaceCode => "Flight A · 3rd place"
    case s =>
      val last = lastRound.getOrElse(s, m.round)
      if m.round == last && m.round > 2 then s"Flight $s · Final"
      else if m.round == last - 1 && m.round > 2 then s"Flight $s · Semifinal"
      else s"${stageLabel(s)} · Round ${m.round}"

  /** @param thirdPlaceRound the round of the Flight A final when there is a third-place match */
  def routeNote(
      m: MatchRow,
      thirdPlaceRound: Option[Int] = None,
      realWins: Boolean = false,
      lastRoundA: Option[Int] = None
  ): String =
    val fixed = fixedRouteNote(m, thirdPlaceRound)
    (m.stage, m.round) match
      case ("A", 2) if realWins =>
        "Winner stays in A · Loser → Flight B (Flight C if it was their first real match)"
      // A player who had a round-1 bye has only one real win here: they drop to Flight B instead of going out.
      case ("A", 3) if realWins && fixed.isEmpty && !lastRoundA.contains(3) =>
        "Loser is out (Flight B if it was only their second real match)"
      case _ => fixed

  private def fixedRouteNote(m: MatchRow, thirdPlaceRound: Option[Int]): String = (m.stage, m.round) match
    case ("R1", _) => "Winner → Flight A · Loser → Flight C"
    case ("A", r) if thirdPlaceRound.contains(r + 1) && m.code != FlightDraw.ThirdPlaceCode =>
      "Winner → Final · Loser → 3rd place match"
    case ("A", 2) => "Winner stays in A · Loser → Flight B"
    case ("C", 2) => "Winner stays in C · Loser → Flight D"
    case _        => ""

  def sourceNote(src: Option[String]): String = src match
    case Some(s) if s.startsWith("W:") => s"Winner of ${s.drop(2)}"
    case Some(s) if s.startsWith("L:") => s"Loser of ${s.drop(2)}"
    case _                             => ""

  def matches(event: EventRow, rows: List[MatchRow], entries: Map[Long, EntryRow]): List[MatchView] =
    val resolved = Progression.resolve(rows.map(_.state), event.realWins)
    val lastRound = rows.groupBy(_.stage).view.mapValues(_.map(_.round).max).toMap
    val thirdPlaceRound = rows.find(_.code == FlightDraw.ThirdPlaceCode).map(_.round)
    val fmt = FormatView.of(event.scoreFormat)
    rows.map { m =>
      val r = resolved(m.code)
      def sv(s: Slot) = Progression.entryOf(s).flatMap(entries.get).map(side)
      def note(s: Slot, src: Option[String]) = s match
        case Slot.Empty   => "Bye"
        case Slot.Unknown => sourceNote(src)
        case Slot.Open    => EmptyPlace
        case _            => ""
      val withdrawn = m.stage == "RR" && (Progression.entryOf(r.a) ++ Progression.entryOf(r.b))
        .exists(id => entries.get(id).exists(_.withdrawn))
      val status =
        if m.finished then "Done"
        else if withdrawn || r.isVoid then "Void"
        else if r.isBye then "Bye"
        else if r.playable then (if m.court.isDefined then "OnCourt" else "Ready")
        else "Waiting"
      MatchView(
        m.id,
        event.id,
        event.code,
        event.name,
        m.code,
        m.stage,
        m.round,
        m.position,
        label(m, lastRound),
        routeNote(m, thirdPlaceRound, event.realWins, lastRound.get("A")),
        sv(r.a),
        sv(r.b),
        note(r.a, m.sourceA),
        note(r.b, m.sourceB),
        status,
        m.games,
        m.winner,
        m.walkover,
        m.court,
        m.calledAt,
        m.finishedAt,
        m.needsReplay,
        fmt,
        event.playDate,
        sourceNote(m.sourceA),
        sourceNote(m.sourceB),
        m.manualA && m.sourceA.isDefined && r.a == Slot.Empty,
        m.manualB && m.sourceB.isDefined && r.b == Slot.Empty,
        m.replacedA.flatMap(entries.get).map(_.names),
        m.replacedB.flatMap(entries.get).map(_.names),
        r.a == Slot.Open,
        r.b == Slot.Open,
        m.manualA && m.openA && m.sourceA.isDefined,
        m.manualB && m.openB && m.sourceB.isDefined
      )
    }

  def standings(views: List[MatchView], entries: Map[Long, EntryRow]): List[StandingView] =
    val rr = views.filter(_.stage == "RR")
    val ids = rr.flatMap(_.entryIds).distinct.filter(id => entries.get(id).exists(!_.withdrawn))
    val played = rr.filter(v => v.status == "Done" && v.a.isDefined && v.b.isDefined).map { v =>
      Standings.Played(
        v.a.get.entryId,
        v.b.get.entryId,
        v.games,
        if v.winner.contains("A") then Side.A else Side.B
      )
    }
    Standings
      .compute(ids, played)
      .map(r =>
        StandingView(r.rank, side(entries(r.entryId)), r.played, r.won, r.lost, r.pointsFor, r.pointsAgainst)
      )

  /** Champion and runner-up of each flight once its final is played. */
  def flightResults(views: List[MatchView]): List[FlightResult] =
    List("A", "B", "C", "D").flatMap { f =>
      val ms = views.filter(_.stage == f)
      Option.when(ms.nonEmpty) {
        val main = ms.filterNot(_.code == FlightDraw.ThirdPlaceCode)
        val last = main.maxBy(_.round)
        val fm = main.filter(_.round == last.round).headOption
        def winnerOf(m: MatchView) = if m.status == "Bye" then m.a.orElse(m.b) else m.winnerSide
        val third = ms.find(_.code == FlightDraw.ThirdPlaceCode).flatMap(winnerOf)
        FlightResult(f, fm.flatMap(winnerOf), fm.flatMap(_.loserSide), third)
      }
    }
