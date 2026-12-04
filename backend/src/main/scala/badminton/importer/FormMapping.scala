package badminton.importer

import badminton.domain.*

import java.time.{LocalDate, LocalDateTime}

/** One event a player ticked on the form, with the partner name they typed (doubles only). */
final case class Selection(code: String, partner: Option[String])

/** One row of the registration form, cleaned up but not yet checked against the rules. */
final case class Registration(
    row: Int,
    submittedAt: Option[LocalDateTime],
    firstName: String,
    lastName: String,
    email: String,
    phone: String,
    dob: Option[LocalDate],
    gender: Option[Gender],
    club: String,
    level: String,
    state: String,
    selections: List[Selection],
    /** Optional "How to say your name" column: a sound-alike spelling for spoken court calls. */
    sayAs: Option[String] = None
):
  def fullName: String = Names.display(s"$firstName $lastName")
  def key: String = Names.key(s"$firstName $lastName")

final case class ParsedForm(
    registrations: List[Registration],
    blankRows: Int,
    unknownColumns: List[String],
    badRows: List[(Int, String)]
)

/** Maps the registration form's CSV columns to registrations. Columns are found by header name. */
object FormMapping:

  private def norm(h: String) = h.toLowerCase.replace("’", "'").replaceAll("\\s+", " ").trim

  /** Works out which event an event column (e.g. "U17 Boys Mixed Doubles") is for. */
  def eventFor(header: String): Option[EventDef] =
    val h = norm(header).replace("'s", "")
    if h.contains("partner") || !(h.contains("singles") || h.contains("doubles")) then None
    else
      val age =
        if h.contains("u13") || h.contains("under 13") then AgeGroup.U13
        else if h.contains("u17") || h.contains("under 17") then AgeGroup.U17
        else if h.contains("senior") then AgeGroup.Senior
        else AgeGroup.Open
      val discipline =
        if h.contains("mixed") then Discipline.Mixed
        else if h.contains("doubles") then Discipline.Doubles
        else Discipline.Singles
      val gender =
        if discipline == Discipline.Mixed then None
        else if Seq("women", "woman", "girl", "ladies").exists(h.contains) then Some(Gender.Female)
        else if Seq("men", "boy").exists(h.contains) then Some(Gender.Male)
        else None
      EventCatalog.all.find(e => e.ageGroup == age && e.discipline == discipline && e.gender == gender)

  private def selected(v: String): Boolean =
    val s = v.trim.toLowerCase
    s.nonEmpty && s != "no" && s != "n" && s != "false" && s != "0"

  def parseGender(raw: String): Option[Gender] =
    raw.trim.toLowerCase.headOption match
      case Some('m') | Some('b')             => Some(Gender.Male)
      case Some('f') | Some('w') | Some('g') => Some(Gender.Female)
      case _                                 => None

  /** @param customEvents (code, name) of the tournament's custom events, matched to columns by name */
  def parse(text: String, customEvents: List[(String, String)] = Nil): Either[String, ParsedForm] =
    val rows = Csv.parse(text)
    if rows.isEmpty then Left("The file is empty.")
    else
      val header = rows.head.map(norm)
      def col(names: String*): Option[Int] =
        names.view
          .map(n => header.indexWhere(_ == n))
          .find(_ >= 0)
          .orElse(names.view.map(n => header.indexWhere(_.contains(n))).find(_ >= 0))

      val first = col("name - first name", "first name", "first")
      val last = col("name - last name", "last name", "last")
      if first.isEmpty || last.isEmpty then
        Left("Could not find the first-name and last-name columns. Is this the registration form export?")
      else
        val idx = Map(
          "submitted" -> col("submission date", "submitted", "timestamp"),
          "email" -> col("email"),
          "phone" -> col("phone number", "phone"),
          "dob" -> col("date of birth", "dob", "birth"),
          "gender" -> col("gender"),
          "club" -> col("badminton club", "club"),
          "level" -> col("select skill level", "skill level", "level"),
          "state" -> col("address - state", "state"),
          "sayAs" -> col("how to say your name", "name pronunciation", "pronunciation")
        )
        // A custom event matches the column with exactly its name; otherwise the standard events are recognised.
        val customByName = customEvents.map((code, name) => norm(name) -> code).toMap
        def codeFor(h: String): Option[String] = customByName.get(norm(h)).orElse(eventFor(h).map(_.code))
        // Event columns, each optionally followed by its partner-name column.
        val eventCols: List[(Int, String, Option[Int])] =
          rows.head.indices.toList.flatMap { i =>
            codeFor(rows.head(i)).map { code =>
              val partner = Option(i + 1).filter(j => j < header.size && header(j).contains("partner"))
              (i, code, partner)
            }
          }
        val unknown = rows.head.toList.filter { h =>
          norm(h).matches(".*(singles|doubles).*") && !norm(h).contains("partner") && codeFor(h).isEmpty
        }

        var blank = 0
        val bad = List.newBuilder[(Int, String)]
        val regs = rows.zipWithIndex.drop(1).flatMap { (r, i) =>
          val rowNo = i + 1
          def get(j: Option[Int]) = j.flatMap(r.lift).getOrElse("").trim
          val fn = get(first)
          val ln = get(last)
          if r.forall(_.trim.isEmpty) then
            blank += 1
            None
          else if fn.isEmpty && ln.isEmpty then
            bad += rowNo -> "Row has data but no player name; it was skipped."
            None
          else
            val selections = eventCols.collect {
              case (i, code, p) if selected(get(Some(i))) => Selection(code, p.map(j => get(Some(j))))
            }
            Some(
              Registration(
                row = rowNo,
                submittedAt = Dates.dateTime(get(idx("submitted"))),
                firstName = Names.display(fn),
                lastName = Names.display(ln),
                email = get(idx("email")),
                phone = get(idx("phone")),
                dob = Dates.date(get(idx("dob"))),
                gender = parseGender(get(idx("gender"))),
                club = get(idx("club")),
                level = get(idx("level")),
                state = get(idx("state")),
                selections = selections,
                sayAs = Option(get(idx("sayAs"))).filter(_.nonEmpty)
              )
            )
        }
        Right(ParsedForm(regs.toList, blank, unknown, bad.result()))
