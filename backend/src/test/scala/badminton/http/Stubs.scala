package badminton.http

import badminton.service.*
import cats.effect.IO

/** Services that fail if called, for route tests that do not use them. */
object Stubs:
  private def no[A]: IO[A] = IO.raiseError(new IllegalStateException("not used in this test"))

  val imports: ImportService = new ImportService:
    def importCsv(tid: Long, fileName: String, csv: String) = no
    def view(tid: Long) = no
    def refresh(tid: Long) = no
    def decide(tid: Long, issueKey: String, action: String) = no
    def undo(tid: Long, issueKey: String) = no
    def entries(tid: Long) = no
