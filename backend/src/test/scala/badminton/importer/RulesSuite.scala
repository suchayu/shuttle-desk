package badminton.importer

import badminton.domain.Gender

import java.time.{LocalDate, LocalDateTime}

class RulesSuite extends munit.FunSuite:
  private val day = LocalDate.of(2026, 5, 16)

  // ---- The fake registration file with planted mistakes -------------------------------------------------

  private lazy val form =
    FormMapping.parse(scala.io.Source.fromResource("registrations-test.csv").mkString).toOption.get
  private def analyse(fixes: Map[String, String] = Map.empty) = Rules.analyse(form.registrations, fixes, day)

  test("the test file has 96 registrations, 3 blank rows and every event column recognised"):
    assertEquals(form.registrations.size, 96)
    assertEquals(form.blankRows, 3)
    assertEquals(form.unknownColumns, Nil)

  test("every planted mistake is found, and nothing else needs a decision"):
    val open = analyse().issues.filter(_.open).map(_.key).toSet
    assertEquals(
      open,
      Set(
        "dup:tara ito",
        "level:sofia quinn",
        "age:BS13:noah garcia",
        "age:SWS:sofia park",
        "singles:luis singh",
        "unreg:MD:jason joshi",
        "request:WD:olivia lopez",
        "mixed:XD:andrew lopez|luis carter"
      )
    )

  test("messy and misspelled partner names that can be matched are fixed automatically"):
    val auto = analyse().issues.filter(_.severity == Severity.Auto).map(_.key)
    assert(auto.contains("tidy:SMD:luis singh"))
    assert(auto.contains("partnerfix:XD:sofia quinn"))
    val xd = analyse().entries.filter(_.eventCode == "XD")
    assert(xd.exists(e => Set(e.player1, e.player2.get) == Set("sofia quinn", "andrew hughes")))

  test("entries blocked by a must-fix problem are hidden until the admin decides"):
    val a = analyse()
    assertEquals(
      a.entries.filter(_.hidden).map(e => (e.eventCode, e.key)).toSet,
      Set(("BS13", "noah garcia"), ("SWS", "sofia park"), ("XD", "andrew lopez|luis carter"))
    )

  test("deciding a problem un-hides or moves the entry"):
    val a = analyse(
      Map(
        "age:BS13:noah garcia" -> "move:BS17",
        "mixed:XD:andrew lopez|luis carter" -> "remove",
        "age:SWS:sofia park" -> "allow"
      )
    )
    assertEquals(a.entries.count(_.hidden), 0)
    assert(a.entries.exists(e => e.eventCode == "BS17" && e.key == "noah garcia"))
    assert(!a.entries.exists(e => e.eventCode == "BS13" && e.key == "noah garcia"))
    assert(!a.entries.exists(_.key == "andrew lopez|luis carter"))
    assertEquals(
      a.issues.find(_.key == "age:BS13:noah garcia").flatMap(_.resolutionLabel),
      Some("Move to U17 Boys Singles")
    )

  test("team levels: sum for registered pairs, double for an unregistered partner"):
    val a = analyse()
    val players = a.players.map(p => p.key -> p).toMap
    val md = a.entries.filter(_.eventCode == "MD")
    md.foreach { e =>
      val expected = e.player2 match
        case Some(p2) => players(e.player1).levelPoints + players(p2).levelPoints
        case None     => players(e.player1).levelPoints * 2
      assertEquals(e.teamLevel, expected, e.key)
    }

  test("teams without a registered partner are listed after confirmed teams"):
    val md = analyse().entries.filter(_.eventCode == "MD").sortBy(_.order)
    assertEquals(md.last.partnerStatus, PartnerStatus.Unregistered)
    assertEquals(md.last.partnerName, Some("Frank Castellano"))

  test("removing one singles event resolves the two-singles problem"):
    val a = analyse(Map("singles:luis singh" -> "remove:MS"))
    assert(!a.entries.exists(e => e.eventCode == "MS" && e.key == "luis singh"))
    assert(a.entries.exists(e => e.eventCode == "SMS" && e.key == "luis singh"))

  test("a decision for an action that is not offered is ignored"):
    val a = analyse(Map("mixed:XD:andrew lopez|luis carter" -> "delete everything"))
    assert(a.issues.find(_.key == "mixed:XD:andrew lopez|luis carter").get.open)

  // ---- Small hand-made cases ------------------------------------------------------------------------------

  private def reg(row: Int, first: String, last: String, gender: Gender, sels: (String, String)*) =
    Registration(
      row,
      Some(LocalDateTime.of(2026, 3, row, 9, 0)),
      first,
      last,
      "",
      "",
      Some(LocalDate.of(1995, 1, 1)),
      Some(gender),
      "CBA",
      "B",
      "MD",
      sels.toList.map((c, p) => Selection(c, Option(p).filter(_.nonEmpty)))
    )

  test("a misspelled partner with no matching registration must be fixed; linking pairs them"):
    val regs = List(
      reg(1, "Mei", "Lin", Gender.Female, "WD" -> "Nina Patle"),
      reg(2, "Nina", "Patel", Gender.Female, "WD" -> "")
    )
    val before = Rules.analyse(regs, Map.empty, day)
    val issue = before.issues.find(_.key == "partner:WD:mei lin").get
    assertEquals(issue.severity, Severity.MustFix)
    assertEquals(issue.actions.head.id, "link:nina patel")
    // Nina asked for a partner but Mei's entry is hidden until linked.
    val after = Rules.analyse(regs, Map("partner:WD:mei lin" -> "link:nina patel"), day)
    assertEquals(after.entries.filter(_.eventCode == "WD").map(_.key), List("mei lin|nina patel"))

  test("a partner who is registered but did not tick the event is paired anyway"):
    val regs =
      List(reg(1, "Raj", "Mehta", Gender.Male, "MD" -> "Eric Singh"), reg(2, "Eric", "Singh", Gender.Male))
    val a = Rules.analyse(regs, Map.empty, day)
    assertEquals(a.entries.map(_.key), List("eric singh|raj mehta"))
    assertEquals(a.issues.find(_.key == "partnerevent:MD:raj mehta").map(_.severity), Some(Severity.Check))

  test("a player in an event for the other gender must be fixed"):
    val a = Rules.analyse(List(reg(1, "Grace", "Kim", Gender.Female, "MS" -> "")), Map.empty, day)
    assertEquals(a.issues.map(_.key), List("evgender:MS:grace kim"))
    assert(a.entries.head.hidden)

  test("duplicate submissions: the latest is used unless the admin keeps the first"):
    val first = reg(1, "Ava", "Zhang", Gender.Female, "WS" -> "")
    val second = reg(5, "Ava", "Zhang", Gender.Female, "WD" -> "")
    assertEquals(Rules.analyse(List(first, second), Map.empty, day).entries.map(_.eventCode), List("WD"))
    assertEquals(
      Rules.analyse(List(first, second), Map("dup:ava zhang" -> "keep_first"), day).entries.map(_.eventCode),
      List("WS")
    )

  // ---- Multi-day tournaments and the events the tournament offers ----------------------------------------

  private def events(days: Map[String, LocalDate] = Map.empty) =
    badminton.domain.EventCatalog.all.map(e => EventRule.standard(e, days.getOrElse(e.code, day)))

  test("age is measured on the event's day: a player who turns 13 on day 2 cannot play U13 that day"):
    val noah = reg(1, "Noah", "Kim", Gender.Male, "BS13" -> "").copy(dob = Some(LocalDate.of(2013, 5, 17)))
    val dayOne = Rules.analyse(List(noah), Map.empty, events())
    assertEquals(dayOne.issues.map(_.key), Nil)
    val dayTwo = Rules.analyse(List(noah), Map.empty, events(Map("BS13" -> day.plusDays(1))))
    val issue = dayTwo.issues.find(_.key == "age:BS13:noah kim").get
    assertEquals(issue.severity, Severity.MustFix)
    assert(issue.actions.exists(_.id == "move:BS17"), issue.actions.toString)

  test("a registration for an event the tournament does not offer is flagged and left out"):
    val ava = reg(1, "Ava", "Zhang", Gender.Female, "WS" -> "", "GS13" -> "")
    val offered = events().filterNot(_.code == "GS13")
    val a = Rules.analyse(List(ava), Map.empty, offered)
    assertEquals(a.entries.map(_.eventCode), List("WS"))
    val issue = a.issues.find(_.key == "notoffered:GS13:ava zhang").get
    assertEquals(issue.severity, Severity.Check)

  test("a custom event's age rule is checked like the standard ones"):
    import badminton.domain.{AgeRule, Discipline}
    val masters = EventRule(
      "C1",
      "Masters 60+ Men's Singles",
      Discipline.Singles,
      Some(Gender.Male),
      AgeRule(Some(60), None),
      day
    )
    val young = reg(1, "Raj", "Mehta", Gender.Male, "C1" -> "")
    val a = Rules.analyse(List(young), Map.empty, events() :+ masters)
    assert(a.issues.exists(_.key == "age:C1:raj mehta"), a.issues.map(_.key).toString)
