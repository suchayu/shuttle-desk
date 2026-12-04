package badminton.importer

import java.time.{LocalDate, LocalDateTime}

class NormalizeSuite extends munit.FunSuite:

  test("CSV: quoted commas, doubled quotes, CRLF and a byte-order mark"):
    val rows = Csv.parse("﻿a,b,c\r\n1,\"Apt 4, Building B\",\"say \"\"hi\"\"\"\r\n")
    assertEquals(rows, Vector(Vector("a", "b", "c"), Vector("1", "Apt 4, Building B", "say \"hi\"")))

  test("CSV: empty trailing fields are kept and a final line without newline is read"):
    assertEquals(Csv.parse("x,,\ny,z,"), Vector(Vector("x", "", ""), Vector("y", "z", "")))

  test("names: comparison key ignores case and extra spaces"):
    assertEquals(Names.key("  samuel   ELLIS "), "samuel ellis")

  test("names: display title-cases all-lower or all-upper input, keeps mixed case"):
    assertEquals(Names.display("  jun   lopez "), "Jun Lopez")
    assertEquals(Names.display("MARY-ANNE O'NEIL"), "Mary-Anne O'neil")
    assertEquals(Names.display("McDonald"), "McDonald")

  test("names: partner requests are recognised"):
    assert(Names.isRequest("Request partner"))
    assert(Names.isRequest("REQ"))
    assert(Names.isRequest(""))
    assert(!Names.isRequest("Frank Castellano"))

  test("levels: A+ through D map to 8 through 1; anything else is unknown"):
    assertEquals(Levels.Labels.map((l, _) => Levels.points(l)), (8 to 1 by -1).map(Some(_)).toList)
    assertEquals(Levels.points(" b+ "), Some(6))
    assertEquals(Levels.points(""), None)
    assertEquals(Levels.points("Expert"), None)

  test("clubs: known spellings collapse to one code; no club becomes the state"):
    assertEquals(Clubs.code("Capital Badminton Association", "MD"), "CBA")
    assertEquals(Clubs.code("cba", "MD"), "CBA")
    assertEquals(Clubs.code("Northern Virginia BC", "VA"), "NVBC")
    assertEquals(Clubs.code("NOVA Badminton", "VA"), "NVBC")
    assertEquals(Clubs.code("Loch Raven", "MD"), "LRVN")
    assertEquals(Clubs.code("None", "VA"), "VA")
    assertEquals(Clubs.code("", ""), "IND")
    assertEquals(Clubs.code("Silver Spring BC", "MD"), "SILVSPR")

  test("dates: ISO and US formats; age is whole years on the tournament date"):
    assertEquals(Dates.date("12/07/2011"), Some(LocalDate.of(2011, 12, 7)))
    assertEquals(Dates.date("2011-12-07"), Some(LocalDate.of(2011, 12, 7)))
    assertEquals(Dates.date("not a date"), None)
    // Two-digit years are in the past, not the future.
    assertEquals(Dates.date("04/07/85"), Some(LocalDate.of(1985, 4, 7)))
    assertEquals(Dates.date("4/7/62"), Some(LocalDate.of(1962, 4, 7)))
    assertEquals(Dates.date("12/7/11"), Some(LocalDate.of(2011, 12, 7)))
    assertEquals(Dates.dateTime("2026-03-01 17:38:00"), Some(LocalDateTime.of(2026, 3, 1, 17, 38)))
    val day = LocalDate.of(2026, 5, 16)
    assertEquals(Dates.ageOn(LocalDate.of(1986, 5, 16), day), 40)
    assertEquals(Dates.ageOn(LocalDate.of(1986, 5, 17), day), 39)
