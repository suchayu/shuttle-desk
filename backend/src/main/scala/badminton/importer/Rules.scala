package badminton.importer

import badminton.domain.*

import java.time.{LocalDate, LocalDateTime}
import scala.collection.mutable
import scala.math.Ordering.Implicits.infixOrderingOps

/** How serious a problem is. MustFix problems hide the affected entries until the admin decides. */
enum Severity:
  case MustFix, Check, Auto

final case class IssueAction(id: String, label: String)

final case class Issue(
    key: String,
    severity: Severity,
    kind: String,
    where: String,
    message: String,
    actions: List[IssueAction],
    resolution: Option[String]
):
  def resolutionLabel: Option[String] = resolution.flatMap(r => actions.find(_.id == r).map(_.label))

  /** Still waiting for the admin. Auto-fixed issues are informational. */
  def open: Boolean = resolution.isEmpty && severity != Severity.Auto
  def blocking: Boolean = severity == Severity.MustFix && resolution.isEmpty

enum PartnerStatus:
  case Singles, Registered, Unregistered, Requested

final case class PlayerRecord(
    key: String,
    firstName: String,
    lastName: String,
    email: String,
    phone: String,
    dob: Option[LocalDate],
    gender: Option[Gender],
    clubRaw: String,
    clubCode: String,
    levelPoints: Int,
    submittedAt: Option[LocalDateTime],
    row: Int
):
  def fullName: String = s"$firstName $lastName"

final case class EntryRecord(
    eventCode: String,
    key: String,
    player1: String,
    player2: Option[String],
    partnerName: Option[String],
    partnerStatus: PartnerStatus,
    teamLevel: Int,
    registeredAt: Option[LocalDateTime],
    order: Int,
    hidden: Boolean
)

final case class Analysis(players: List[PlayerRecord], entries: List[EntryRecord], issues: List[Issue])

/** An event the tournament offers, as the rules need it: who may enter and the day it is played. */
final case class EventRule(
    code: String,
    name: String,
    discipline: Discipline,
    gender: Option[Gender],
    rule: AgeRule,
    /** The event's day, or the tournament's start date if no day is set. Ages are checked on this day. */
    day: LocalDate
)

object EventRule:
  def standard(e: EventDef, day: LocalDate): EventRule =
    EventRule(e.code, e.name, e.discipline, e.gender, e.ageRule, day)

  def of(e: Event, tournamentStart: LocalDate): EventRule =
    EventRule(e.code, e.name, e.discipline, e.gender, e.ageRule, e.playDate.getOrElse(tournamentStart))

/** The registration rules (carried over from CSV2024.rex, plus the new age and event checks).
  *
  * Pure: the same registrations and fixes always give the same result, so re-importing a newer CSV keeps
  * every decision the admin already made (fixes are keyed by stable issue keys).
  */
object Rules:

  /** Same discipline and gender, among the offered events the player fits on that event's day: the closest
    * junior group first, then events without an upper age limit.
    */
  def suggestedEvent(e: EventRule, dob: LocalDate, offered: List[EventRule]): Option[EventRule] =
    offered
      .filter(x => x.code != e.code && x.discipline == e.discipline && x.gender == e.gender)
      .filter(x => x.rule.eligible(Dates.ageOn(dob, x.day)))
      .sortBy(x => (x.rule.underAge.getOrElse(999), -x.rule.minAge.getOrElse(0)))
      .headOption

  private def timeKey(t: Option[LocalDateTime], row: Int) = (t.map(_.toString).getOrElse("9999"), row)

  /** All 20 standard events, played on `day` (single-day tournaments and tests). */
  def analyse(regs: List[Registration], fixes: Map[String, String], day: LocalDate): Analysis =
    analyse(regs, fixes, EventCatalog.all.map(EventRule.standard(_, day)))

  /** @param events the events this tournament offers, with their age rules and days */
  def analyse(regs: List[Registration], fixes: Map[String, String], events: List[EventRule]): Analysis =
    val offered: Map[String, EventRule] = events.map(e => e.code -> e).toMap
    val eventOrder: Map[String, Int] = events.map(_.code).zipWithIndex.toMap
    val issues = mutable.LinkedHashMap.empty[String, Issue]

    /** Records a problem and returns the admin's decision for it, if any. */
    def raise(
        key: String,
        severity: Severity,
        kind: String,
        where: String,
        message: String,
        actions: List[(String, String)]
    ): Option[String] =
      val acts = actions.map(IssueAction.apply)
      val chosen = fixes.get(key).filter(id => acts.exists(_.id == id))
      issues.getOrElseUpdate(key, Issue(key, severity, kind, where, message, acts, chosen))
      chosen

    def eventName(code: String) =
      offered.get(code).map(_.name).orElse(EventCatalog.byCode(code).map(_.name)).getOrElse(code)
    def discipline(code: String) = offered.get(code).map(_.discipline)

    // 1. Duplicate submissions: keep the latest unless the admin says otherwise.
    val chosenRegs: List[Registration] =
      regs
        .groupBy(_.key)
        .values
        .map { rs =>
          if rs.size == 1 then rs.head
          else
            val sorted = rs.sortBy(r => timeKey(r.submittedAt, r.row))
            val key = s"dup:${rs.head.key}"
            val fix = raise(
              key,
              Severity.Check,
              "Duplicate registration",
              s"${rs.size} submissions",
              s"${sorted.last.fullName} submitted the form ${rs.size} times (rows ${sorted.map(_.row).mkString(", ")}). " +
                "Only one submission is used.",
              List("keep_latest" -> "Keep the latest", "keep_first" -> "Keep the first")
            )
            if fix.contains("keep_first") then sorted.head else sorted.last
        }
        .toList
        .sortBy(r => timeKey(r.submittedAt, r.row))

    // 2. Players: gender, skill level and club.
    val players: List[PlayerRecord] = chosenRegs.map { r =>
      val gender = r.gender.orElse {
        raise(
          s"gender:${r.key}",
          Severity.MustFix,
          "Gender missing",
          "Registration",
          s"${r.fullName} did not give a gender, so their entries are hidden.",
          List("gender:Male" -> "Male", "gender:Female" -> "Female")
        ).map(g => Gender.valueOf(g.stripPrefix("gender:")))
      }
      val level = Levels.points(r.level).getOrElse {
        val fix = raise(
          s"level:${r.key}",
          Severity.Check,
          "Skill level missing",
          "Registration",
          s"${r.fullName} left skill level blank. Counted as C (3 points), the default.",
          ("keep" -> "Keep C") :: Levels.Labels.filterNot(_._1 == "C").map((l, _) => s"level:$l" -> s"Set $l")
        )
        fix.flatMap(f => Levels.points(f.stripPrefix("level:"))).getOrElse(Levels.Default)
      }
      PlayerRecord(
        r.key,
        r.firstName,
        r.lastName,
        r.email,
        r.phone,
        r.dob,
        gender,
        r.club,
        Clubs.code(r.club, r.state),
        level,
        r.submittedAt,
        r.row
      )
    }
    val byKey = players.map(p => p.key -> p).toMap
    val regByKey = chosenRegs.map(r => r.key -> r).toMap
    val genderMissing = players.filter(_.gender.isEmpty).map(p => p.key -> s"gender:${p.key}").toMap

    // 3. Event selections: gender, age and the one-singles-event rule.
    final case class Sel(player: String, code: String, partner: Option[String], blockers: List[String])

    val selections: List[Sel] = players.flatMap { p =>
      val all = regByKey(p.key).selections.distinctBy(_.code)
      // Registrations for events this tournament does not offer are flagged, not silently dropped.
      val (raw, notOffered) = all.partition(s => offered.contains(s.code))
      notOffered.foreach { s =>
        raise(
          s"notoffered:${s.code}:${p.key}",
          Severity.Check,
          "Event not offered",
          eventName(s.code),
          s"${p.fullName} registered for ${eventName(s.code)}, which this tournament does not offer. " +
            "The entry is left out; add the event on the Events page if it should be played.",
          List("ok" -> "OK, leave it out")
        )
      }
      val checked = raw.flatMap { s =>
        val ev = offered(s.code)
        var code = s.code
        var blockers = genderMissing.get(p.key).toList
        var keep = true

        (ev.gender, p.gender) match
          case (Some(eg), Some(pg)) if eg != pg =>
            val key = s"evgender:${s.code}:${p.key}"
            raise(
              key,
              Severity.MustFix,
              "Entered an event for the other gender",
              ev.name,
              s"${p.fullName} is registered as $pg but entered ${ev.name}.",
              List("remove" -> "Remove this entry", "allow" -> "Allow anyway")
            ) match
              case Some("remove") => keep = false
              case Some(_)        => ()
              case None           => blockers ::= key
          case _ => ()

        if keep && !ev.rule.isOpen then
          p.dob match
            case None =>
              raise(
                s"dob:${p.key}",
                Severity.Check,
                "Date of birth missing",
                ev.name,
                s"${p.fullName} has no valid date of birth, so age groups cannot be checked.",
                List("allow" -> "OK")
              )
            case Some(dob) =>
              // Ages are checked on the day the event is played.
              val years = Dates.ageOn(dob, ev.day)
              if !ev.rule.eligible(years) then
                val key = s"age:${s.code}:${p.key}"
                val suggestion = suggestedEvent(ev, dob, events)
                val kind = ev.rule.minAge match
                  case Some(min) if years < min =>
                    if min == 40 then "Too young for Seniors" else "Too young for this event"
                  case _ => "Too old for age group"
                raise(
                  key,
                  Severity.MustFix,
                  kind,
                  ev.name,
                  s"${p.fullName} was born $dob and is $years on ${ev.day} (the day ${ev.name} is played). " +
                    s"For this event ${ev.rule.describe}.",
                  suggestion.toList.map(sg => s"move:${sg.code}" -> s"Move to ${sg.name}") ++
                    List("remove" -> "Remove this entry", "allow" -> "Allow anyway")
                ) match
                  case Some("remove")                   => keep = false
                  case Some(m) if m.startsWith("move:") => code = m.stripPrefix("move:")
                  case Some(_)                          => ()
                  case None                             => blockers ::= key

        Option.when(keep)(Sel(p.key, code, s.partner, blockers))
      }

      val singles = checked.filter(s => discipline(s.code).contains(Discipline.Singles))
      if singles.size > 1 then
        val names = singles.map(s => eventName(s.code))
        val fix = raise(
          s"singles:${p.key}",
          Severity.Check,
          "Entered two singles events",
          names.mkString(" + "),
          s"${p.fullName} entered ${names.mkString(" and ")}.",
          ("allow" -> "Allow both") :: singles.map(s =>
            s"remove:${s.code}" -> s"Remove from ${eventName(s.code)}"
          )
        )
        fix.filter(_.startsWith("remove:")).map(_.stripPrefix("remove:")) match
          case Some(drop) => checked.filterNot(_.code == drop)
          case None       => checked
      else checked
    }

    // 4. Doubles and mixed: match partner names to registrations.
    enum Target:
      case Found(key: String)
      case NotInEvent(key: String)
      case Mismatch(suggestion: String)
      case Unregistered
      case Requested

    val entries = List.newBuilder[EntryRecord]
    def emit(e: EntryRecord) = entries += e

    selections.filter(s => discipline(s.code).contains(Discipline.Singles)).foreach { s =>
      val p = byKey(s.player)
      emit(
        EntryRecord(
          s.code,
          p.key,
          p.key,
          None,
          None,
          PartnerStatus.Singles,
          p.levelPoints,
          p.submittedAt,
          0,
          hidden = false
        )
      )
    }

    val doublesSel = selections.filter(s => discipline(s.code).exists(_ != Discipline.Singles))
    val blockersOf = mutable.Map.empty[(String, String), List[String]] // (code, player) -> issue keys
    selections.foreach(s => blockersOf((s.code, s.player)) = s.blockers)

    doublesSel.groupBy(_.code).toList.sortBy(_._1).foreach { (code, sels) =>
      val ev = offered(code)
      val inEvent = sels.map(_.player).toSet
      val sorted = sels.sortBy(s => timeKey(byKey(s.player).submittedAt, byKey(s.player).row))

      def classify(s: Sel): Target =
        val raw = s.partner.getOrElse("")
        val k = Names.key(raw)
        if Names.isRequest(raw) || k == s.player then Target.Requested
        else if inEvent.contains(k) then Target.Found(k)
        else if byKey.contains(k) then Target.NotInEvent(k)
        else
          val candidates = inEvent.toList.filter(_ != s.player)
          val best = candidates.map(c => c -> Names.distance(c, k)).sortBy(_._2).headOption
          val lastNameMatch = candidates.find { c =>
            val (cf, cl) = (c.split(" ").head, c.split(" ").last)
            val (kf, kl) = (k.split(" ").head, k.split(" ").last)
            cl == kl && cf.take(3) == kf.take(3)
          }
          best.filter(_._2 <= 2).map(_._1).orElse(lastNameMatch) match
            case Some(sug) => Target.Mismatch(sug)
            case None      => Target.Unregistered

      // Apply the admin's decisions to the raw classification.
      val target: Map[String, Target] = sorted.map { s =>
        val t = classify(s) match
          case Target.Mismatch(sug) =>
            fixes.get(s"partner:$code:${s.player}") match
              case Some(f) if f == s"link:$sug" => Target.Found(sug)
              case Some("unregistered")         => Target.Unregistered
              case _                            => Target.Mismatch(sug)
          case Target.NotInEvent(k) =>
            if fixes.get(s"partnerevent:$code:${s.player}").contains("unregistered") then Target.Unregistered
            else Target.Found(k)
          case other => other
        s.player -> t
      }.toMap

      val paired = mutable.Set.empty[String]
      val teams = mutable.ListBuffer.empty[(String, String)]
      def pair(a: String, b: String) =
        teams += ((a, b)); paired += a; paired += b

      // Pass 1: both named each other.
      sorted.foreach { s =>
        target(s.player) match
          case Target.Found(q)
              if !paired(s.player) && !paired(q) && target.get(q).contains(Target.Found(s.player)) =>
            pair(s.player, q)
          case _ => ()
      }
      // Pass 2: one named the other, who did not name anyone else who is available.
      sorted.foreach { s =>
        target(s.player) match
          case Target.Found(q) if !paired(s.player) && !paired(q) =>
            target.get(q) match
              case Some(Target.Found(r)) if r != s.player => ()
              case _                                      => pair(s.player, q)
          case _ => ()
      }

      // Issues and entries for this event.
      def fullName(k: String) = byKey.get(k).map(_.fullName).getOrElse(k)
      sorted.foreach { s =>
        val p = s.player
        val raw = s.partner.getOrElse("")
        classify(s) match
          case Target.Mismatch(sug) =>
            val key = s"partner:$code:$p"
            if paired(p) && !fixes.get(key).contains(s"link:$sug") then
              raise(
                s"partnerfix:$code:$p",
                Severity.Auto,
                "Partner name corrected",
                ev.name,
                s"""${fullName(p)} wrote "${raw.trim}"; matched to ${fullName(sug)}, who named ${fullName(
                    p
                  )}.""",
                List("ok" -> "OK")
              )
            else
              raise(
                key,
                Severity.MustFix,
                "Partner name does not match",
                ev.name,
                s"""${fullName(
                    p
                  )} wrote their partner as "${raw.trim}". Closest registered player: ${fullName(sug)}.""",
                List(
                  s"link:$sug" -> s"Link to ${fullName(sug)}",
                  "unregistered" -> "Keep as written (not registered)"
                )
              )
          case Target.NotInEvent(k) =>
            raise(
              s"partnerevent:$code:$p",
              Severity.Check,
              "Partner did not tick this event",
              ev.name,
              s"${fullName(k)} is registered but did not select ${ev.name}. They are paired with ${fullName(p)} anyway.",
              List("pair" -> "OK, pair them", "unregistered" -> "Treat partner as not registered")
            )
          case Target.Found(k) if raw.trim != fullName(k) =>
            raise(
              s"tidy:$code:$p",
              Severity.Auto,
              "Partner name tidied",
              ev.name,
              s"""${fullName(p)} typed "$raw"; matched to ${fullName(k)}.""",
              List("ok" -> "OK")
            )
          case _ => ()
      }

      def addBlockers(players: String*) = players.toList.flatMap(p => blockersOf.getOrElse((code, p), Nil))

      teams.foreach { (a0, b0) =>
        val (a, b) =
          if timeKey(byKey(a0).submittedAt, byKey(a0).row) <= timeKey(byKey(b0).submittedAt, byKey(b0).row)
          then (a0, b0)
          else (b0, a0)
        val (pa, pb) = (byKey(a), byKey(b))
        val teamKey = List(a, b).sorted.mkString("|")
        var blockers = addBlockers(a, b)
        var keep = true
        if ev.discipline == Discipline.Mixed && pa.gender.isDefined && pa.gender == pb.gender then
          val key = s"mixed:$code:$teamKey"
          raise(
            key,
            Severity.MustFix,
            "Mixed pair is the same gender",
            ev.name,
            s"${pa.fullName} and ${pb.fullName} registered together for ${ev.name}. Both are listed as ${pa.gender.get}.",
            List("remove" -> "Remove this entry", "allow" -> "Allow anyway")
          ) match
            case Some("remove") => keep = false
            case Some(_)        => ()
            case None           => blockers ::= key
        if keep then
          emit(
            EntryRecord(
              code,
              teamKey,
              a,
              Some(b),
              None,
              PartnerStatus.Registered,
              pa.levelPoints + pb.levelPoints,
              List(pa.submittedAt, pb.submittedAt).flatten.minOption,
              0,
              hidden = blockers.nonEmpty
            )
          )
          blockersOf((code, teamKey)) = blockers
      }

      sorted.filterNot(s => paired(s.player)).foreach { s =>
        val p = byKey(s.player)
        val raw = s.partner.getOrElse("")
        var blockers = addBlockers(s.player)
        var keep = true
        val status = target(s.player) match
          case Target.Requested => PartnerStatus.Requested
          case _                => PartnerStatus.Unregistered

        target(s.player) match
          case Target.Found(q) =>
            val key = s"conflict:$code:${s.player}"
            raise(
              key,
              Severity.MustFix,
              "Partner is already paired",
              ev.name,
              s"${p.fullName} named ${fullName(q)}, but ${fullName(q)} is paired with someone else.",
              List(
                "unregistered" -> s"Enter ${p.fullName} without a partner",
                "remove" -> "Remove this entry"
              )
            ) match
              case Some("remove") => keep = false
              case Some(_)        => ()
              case None           => blockers ::= key
          case Target.Mismatch(_) =>
            blockers ::= s"partner:$code:${s.player}"
          case Target.Requested =>
            raise(
              s"request:$code:${s.player}",
              Severity.Check,
              "Looking for a partner",
              ev.name,
              s"${p.fullName} asked the desk to find a partner.",
              List("keep" -> "Leave on the list", "remove" -> "Remove this entry")
            ).foreach(f => if f == "remove" then keep = false)
          case _ =>
            raise(
              s"unreg:$code:${s.player}",
              Severity.Check,
              "Partner not registered",
              ev.name,
              s"""${p.fullName} named "${Names
                  .display(raw)}" as partner, but there is no registration for them. """ +
                s"Until they register the team counts at double ${p.firstName}'s level.",
              List("keep" -> "Mark partner as unregistered", "remove" -> "Remove this entry")
            ).foreach(f => if f == "remove" then keep = false)

        if keep then
          val key = s"${s.player}|~${if status == PartnerStatus.Requested then "request" else Names.key(raw)}"
          emit(
            EntryRecord(
              code,
              key,
              s.player,
              None,
              Option.when(status == PartnerStatus.Unregistered)(Names.display(raw)),
              status,
              p.levelPoints * 2,
              p.submittedAt,
              0,
              hidden = blockers.nonEmpty
            )
          )
          blockersOf((code, key)) = blockers
      }
    }

    // 5. Club spellings merged into one code (information only).
    players.groupBy(_.clubCode).toList.sortBy(_._1).foreach { (code, ps) =>
      val spellings = ps
        .map(_.clubRaw.trim)
        .filter(s => s.nonEmpty && Clubs.code(s, "") != "IND") // "None", "N/A" are not club names
        .distinctBy(_.toLowerCase)
      if spellings.size > 1 then
        raise(
          s"club:$code",
          Severity.Auto,
          "Club names merged",
          s"${ps.size} players",
          spellings
            .map(s => s"\"$s\"")
            .mkString(", ") + s" are treated as the same club ($code) for seeding.",
          List("ok" -> "OK")
        )
    }

    // 6. Hidden = blocked by a problem the admin has not decided yet. Order = registration order.
    val allIssues = issues.values.toList
    val blockingKeys = allIssues.filter(_.blocking).map(_.key).toSet
    val singlesBlockers = selections.map(s => (s.code, s.player) -> s.blockers).toMap
    val finalEntries = entries
      .result()
      .map { e =>
        val bs =
          blockersOf.getOrElse((e.eventCode, e.key), singlesBlockers.getOrElse((e.eventCode, e.player1), Nil))
        e.copy(hidden = bs.exists(blockingKeys))
      }
      .groupBy(_.eventCode)
      .toList
      .flatMap { (_, es) =>
        // Confirmed entries first, then teams without a registered partner (rule from CSV2024.rex).
        es.sortBy(e =>
          (
            e.partnerStatus != PartnerStatus.Registered && e.partnerStatus != PartnerStatus.Singles,
            e.registeredAt.map(_.toString).getOrElse("9999"),
            e.key
          )
        ).zipWithIndex
          .map((e, i) => e.copy(order = i + 1))
      }
      .sortBy(e => (eventOrder.getOrElse(e.eventCode, Int.MaxValue), e.order))

    Analysis(players, finalEntries, allIssues)
