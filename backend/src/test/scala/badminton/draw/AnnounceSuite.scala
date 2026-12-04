package badminton.draw

import java.time.LocalDate

class AnnounceSuite extends munit.FunSuite:
  private def p(name: String, club: String = "CBA", key: Option[String] = None) =
    Speaker(key.orElse(Some(name.toLowerCase)), name, club)

  private def said(segs: List[Segment]) = segs.map(_.say).mkString(" ")

  test("doubles call: court, event and round, both pairs"):
    val segs = Announce.call(
      7,
      "Open Mixed Doubles",
      "Flight A · Round 2",
      List(p("Anil Tran"), p("Megan Usman")),
      List(p("Chloe Nair", "VA"), p("Jason Jensen", "VA")),
      clubs = false
    )
    assertEquals(
      said(segs),
      "Court 7. Open Mixed Doubles, Flight A, Round 2. Anil Tran and Megan Usman , versus Chloe Nair and Jason Jensen"
    )
    assertEquals(segs(1).text, "Open Mixed Doubles · Flight A · Round 2")

  test("club names only when switched on; a pair from one club says it once"):
    val a = List(p("Anil Tran"), p("Megan Usman"))
    val b = List(p("Chloe Nair", "VA"), p("Jason Jensen", "MD"))
    assert(!said(Announce.call(1, "X", "Round 1", a, b, clubs = false)).contains("CBA"))
    val withClubs = said(Announce.call(1, "X", "Round 1", a, b, clubs = true))
    assert(withClubs.contains("Megan Usman , CBA"), withClubs)
    assert(withClubs.contains("Jason Jensen , VA / MD"), withClubs)

  test("“Say it as” replaces the spoken name; the screen still shows the real name"):
    val segs = Announce.call(
      3,
      "U13 Girls Singles",
      "Round 1",
      List(p("Siobhán Nguyen").copy(sayAs = "shi-VAWN WIN")),
      List(p("Ana Li")),
      clubs = false
    )
    val name = segs.find(_.text == "Siobhán Nguyen").get
    assertEquals(name.say, "shi-VAWN WIN")

  test("a recording is used only in recording mode with a saved recording"):
    val rec = p("Anil Tran").copy(mode = NameMode.Recording, hasRecording = true)
    val noClip = p("Ana Li").copy(mode = NameMode.Recording, hasRecording = false)
    val segs = Announce.call(1, "X", "Round 1", List(rec), List(noClip), clubs = false)
    assertEquals(segs.find(_.text == "Anil Tran").flatMap(_.clip), Some("anil tran"))
    assertEquals(segs.find(_.text == "Ana Li").flatMap(_.clip), None)

  test("if anyone asked not to be named, no names are said and the screen hides them"):
    val a = List(p("Anil Tran").copy(mode = NameMode.None))
    val b = List(p("Ana Li"))
    val segs = Announce.call(4, "Open Men's Singles", "Round 1", a, b, clubs = true)
    assertEquals(said(segs), "Court 4. Open Men's Singles, Round 1. Players, please go to court 4.")
    assert(Announce.hideNames(a, b))
    assert(!Announce.hideNames(b, b))

  test("under 17 on the first day needs a guardian; recordings expire the day after the last day"):
    val start = LocalDate.of(2026, 5, 16)
    assert(Announce.isMinor(Some(LocalDate.of(2010, 1, 1)), start))
    assert(!Announce.isMinor(Some(LocalDate.of(2009, 5, 16)), start), "17th birthday on the day")
    assert(!Announce.isMinor(None, start))
    assert(!Announce.recordingsExpired(start, start))
    assert(Announce.recordingsExpired(start, start.plusDays(1)))

  test("modes parse from their codes"):
    assertEquals(NameMode.parse("voice"), Some(NameMode.Voice))
    assertEquals(NameMode.parse("recording"), Some(NameMode.Recording))
    assertEquals(NameMode.parse("none"), Some(NameMode.None))
    assertEquals(NameMode.parse("shout"), None)
