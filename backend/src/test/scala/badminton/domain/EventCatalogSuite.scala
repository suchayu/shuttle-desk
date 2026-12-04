package badminton.domain

class EventCatalogSuite extends munit.FunSuite:

  test("there are 20 events with unique codes"):
    assertEquals(EventCatalog.all.size, 20)
    assertEquals(EventCatalog.all.map(_.code).distinct.size, 20)

  test("each age group has singles and doubles for both genders plus mixed"):
    AgeGroup.standard.foreach { age =>
      val events = EventCatalog.all.filter(_.ageGroup == age)
      assertEquals(events.size, 5, s"$age")
      assertEquals(events.count(_.discipline == Discipline.Mixed), 1, s"$age")
      assertEquals(events.count(_.gender.contains(Gender.Female)), 2, s"$age")
      assertEquals(events.count(_.gender.contains(Gender.Male)), 2, s"$age")
    }

  test("singles allow 64 entries, doubles and mixed 32 teams"):
    EventCatalog.all.foreach { e =>
      val expected = if e.discipline == Discipline.Singles then 64 else 32
      assertEquals(e.maxEntries, expected, e.code)
    }

  test("junior events are named Boys/Girls, adult events Men's/Women's"):
    assertEquals(EventCatalog.byCode("BS13").map(_.name), Some("U13 Boys Singles"))
    assertEquals(EventCatalog.byCode("SWS").map(_.name), Some("Senior Women's Singles"))
    assertEquals(EventCatalog.byCode("XD17").map(_.name), Some("U17 Mixed Doubles"))

  test("unknown code is not found"):
    assertEquals(EventCatalog.byCode("JS"), None)
