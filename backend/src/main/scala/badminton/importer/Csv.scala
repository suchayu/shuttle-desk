package badminton.importer

/** Minimal RFC 4180 CSV reader: quoted fields, doubled quotes, commas and newlines inside quotes. */
object Csv:

  def parse(text: String): Vector[Vector[String]] =
    val s = text.stripPrefix("﻿") // Excel adds a byte-order mark
    val rows = Vector.newBuilder[Vector[String]]
    var row = Vector.newBuilder[String]
    val field = new StringBuilder
    var inQuotes = false
    var i = 0
    var rowHasContent = false

    def endField(): Unit =
      row += field.toString
      field.clear()

    def endRow(): Unit =
      endField()
      rows += row.result()
      row = Vector.newBuilder[String]
      rowHasContent = false

    while i < s.length do
      val c = s.charAt(i)
      if inQuotes then
        if c == '"' then
          if i + 1 < s.length && s.charAt(i + 1) == '"' then
            field += '"'
            i += 1
          else inQuotes = false
        else field += c
      else
        c match
          case '"' =>
            inQuotes = true
            rowHasContent = true
          case ',' =>
            endField()
            rowHasContent = true
          case '\r' =>
            if i + 1 < s.length && s.charAt(i + 1) == '\n' then i += 1
            endRow()
          case '\n' => endRow()
          case other =>
            field += other
            rowHasContent = true
      i += 1

    if field.nonEmpty || rowHasContent then endRow()
    rows.result()
