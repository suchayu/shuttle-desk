package badminton.importer

import java.time.{LocalDate, LocalDateTime, Period}
import java.time.format.DateTimeFormatter
import scala.util.Try

/** Small, pure clean-up helpers used by the importer. */
object Names:
  /** Comparison key: lower case, single spaces, no dots or commas. "  samuel   ellis " -> "samuel ellis". */
  def key(s: String): String =
    s.toLowerCase.replaceAll("[.,]", " ").trim.split("\\s+").filter(_.nonEmpty).mkString(" ")

  /** Display form: tidy spaces; title-case if the input was all lower or all upper case. */
  def display(s: String): String =
    val tidy = s.trim.split("\\s+").filter(_.nonEmpty).mkString(" ")
    if tidy == tidy.toLowerCase || tidy == tidy.toUpperCase then
      tidy.split(" ").map(w => w.split("-").map(_.toLowerCase.capitalize).mkString("-")).mkString(" ")
    else tidy

  /** Edit distance, used to suggest the intended partner when a name is misspelled. */
  def distance(a: String, b: String): Int =
    val d =
      Array.tabulate(a.length + 1, b.length + 1)((i, j) => if i == 0 then j else if j == 0 then i else 0)
    for i <- 1 to a.length; j <- 1 to b.length do
      val cost = if a(i - 1) == b(j - 1) then 0 else 1
      d(i)(j) = math.min(math.min(d(i - 1)(j) + 1, d(i)(j - 1) + 1), d(i - 1)(j - 1) + cost)
    d(a.length)(b.length)

  /** True when the partner field means "please find me a partner". */
  def isRequest(raw: String): Boolean =
    val k = key(raw)
    k.isEmpty || k.startsWith("req") || k.contains("request") || k == "tbd" || k == "any" || k.contains(
      "need"
    )

object Levels:
  /** A+=8, A=7, B+=6, B=5, C+=4, C=3, D+=2, D=1 (rules from CSV2024.rex). */
  def points(raw: String): Option[Int] =
    raw.trim.toUpperCase.take(2) match
      case "A+" => Some(8)
      case "B+" => Some(6)
      case "C+" => Some(4)
      case "D+" => Some(2)
      case other =>
        other.headOption.collect { case 'A' => 7; case 'B' => 5; case 'C' => 3; case 'D' => 1 }

  val Default = 3 // blank level counts as C
  val Labels: List[(String, Int)] =
    List("A+" -> 8, "A" -> 7, "B+" -> 6, "B" -> 5, "C+" -> 4, "C" -> 3, "D+" -> 2, "D" -> 1)

object Clubs:
  /** Shortens club names to codes so seeding can keep clubmates apart (rules from CSV2024.rex). */
  def code(raw: String, state: String): String =
    val c = raw.trim.toUpperCase.replaceAll("\\s+", " ")
    val fallback = if state.trim.nonEmpty then state.trim.toUpperCase else "IND"
    def first = c.split(" ").head.replaceAll("[^A-Z0-9]", "")
    if c.isEmpty || Set("NONE", "N/A", "NA", "-", "NO", "NO CLUB").contains(c) || c.startsWith("NONE ") then
      fallback
    else if c.startsWith("LOC") || first == "LRBC" then "LRVN"
    else if c.startsWith("TOW") then "TOWSON"
    else if c.startsWith("CAT") then "CAT"
    else if c.startsWith("U OF MD") || first == "UMD" then "UMD"
    else if first == "UEAA" then "NYC"
    else if first == "NOVA" || first == "NORTHERN" then "NVBC"
    else if first == "GARRISON" then "GFS"
    else if first == "ROLAND" then "RPCS"
    else if first == "MEADOWBROOK" then "MAC"
    else if c.startsWith("CAPI") || first == "CBA" then "CBA"
    else if c.startsWith("EAST COAST") then "ECBC"
    else if c.contains("COLUMBIA") then "COLUMBIA"
    else if c.startsWith("SILV") then "SILVSPR"
    else if first.isEmpty then fallback
    else first

object Dates:
  private val dateFormats =
    List("yyyy-MM-dd", "M/d/yyyy", "M/d/yy", "MM/dd/yyyy").map(DateTimeFormatter.ofPattern)
  private val timeFormats =
    List(
      "yyyy-MM-dd HH:mm:ss",
      "yyyy-MM-dd HH:mm",
      "M/d/yyyy H:mm:ss",
      "M/d/yyyy H:mm",
      "yyyy-MM-dd'T'HH:mm:ss"
    )
      .map(DateTimeFormatter.ofPattern)

  /** Parses a date. A two-digit year ("4/7/85") is in the past: Java would read it as 2085, so any year after
    * this year is moved back a century (birth dates are never in the future).
    */
  def date(raw: String): Option[LocalDate] =
    val s = raw.trim
    dateFormats.view.flatMap(f => Try(LocalDate.parse(s, f)).toOption).headOption.map { d =>
      if d.getYear > LocalDate.now().getYear then d.minusYears(100) else d
    }

  def dateTime(raw: String): Option[LocalDateTime] =
    val s = raw.trim
    timeFormats.view
      .flatMap(f => Try(LocalDateTime.parse(s, f)).toOption)
      .headOption
      .orElse(date(s).map(_.atStartOfDay))

  /** Age in whole years on the tournament date. */
  def ageOn(dob: LocalDate, day: LocalDate): Int = Period.between(dob, day).getYears
