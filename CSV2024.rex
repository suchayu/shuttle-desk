/* Regina rexx July 2023 Process tournament roster in the HoCo folder    */

/* MAC Terminal commands to run this REXX code (Windows Console will be similar - point to the REXX code)
	cd
	cd Desktop
	cd HoCo
	cd HoCo_Tournament_2024
	regina CSV2024.REX
*/



/*
	/*  source line numbers displayed after you COMMENT OUT the rest of the program   */ 
		do i = 1 to sourceline(); say i sourceline(i); end i     
		Exit         
*/




Say "___________________________________________________"
Say "Initially get data from registration file from Dunmore and save in the desktop HoCo folder as '2024 Master.csv'"
Say "Then manually append any new registration records to this Master file whenever Dunmore sends more data"
Say " Using Excel ahead of time, sort on Seqnum column (you have to manually provide this info via A3 = A2+1 type of formula"


SAY " Close and release Master CSV file before running REXX to avoid an error"
say

SAY "For draws of 8 or fewer, modify 2nd line in Sort_Event_by_Level routine"

SAY " Is the Master file sorted by sequence number? (Y/N)"
Parse upper pull answer
If left(answer,1) <> "Y" then do; say "sort it and try again"; exit; end



SAY " Close and release CSV file before running REXX to avoid an error"
say



SAY "++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++++"
say "Run date:" date() time()

/*  this program creates 3 main arrays of data:

	CSV.rr, Name.rr, events.rr, state.rr, etc for all the fields
           read in from the actual CSV file
           (rr = 2 to records where record 1 is the header line)
	   CSV.rr  is the actual record that was parsed/	
	   Name.rr is the full name of the player (Fname || Lname)
	   recid  is the name plus the event and used to check for dup registrations
*/

records = 0; Players = 0; entries = 0
MS = 0; MD = 0; WS= 0; WD=0; XD=0; SXD=0; SMS=0; SWD=0; SMD=0; JS = 0; JD = 0; MMD = 0; recid=0; recid. = ""/* initialize number of entries in each event and the Duplicate checking counter */

/************************************ main line *************************/
Say "************************************************************************"


say "Build HoCo files in the" Directory_path "folder"
CSVdir = "/Users/wiker/Desktop/HoCo/HoCo_Tournament_2024/"  /* Rick's iMac */	

Call Read_CSV_File

Call Add_Partner_Information_To_Doubles_Entries

Call Sort_Entries_By_Event_and_Regdt
Call Create_HTML_for_Entries_so_Far

Call Create_Seedings
Call Write_Alphabetic_Registration_list_for_Saturday
Call Write_Alphabetic_Registration_list_for_Sunday 

say; say "End of program."
Exit 0
/************************************ main line *************************/



Read_CSV_File:
/* REGINA CODE TO READ CSV FILE */ 


	CSVfile = CSVdir||"2024 Master.csv"  


	IF LINES(CSVfile) = 0 THEN DO 
	       SAY "can't find CSV file" CSVfile
	       parse pull .	
 	       exit 8	 
 	       end 
	
	say 
	say "Begin reading the CSV data file: " CSVfile 
	
	say 

	RR=0     /* this is the number of records read so far  */
	do forever until (EOF = "") 
		contents = linein(CSVfile) 

                If length(contents) < 20 then Leave /* skip blank lines */
   		RR = RR + 1
		
		/* first record has column headers */
		IF rr = 1 then do; headers = contents; iterate; end

   		DATALINE.RR = STRIP(contents);  		
		Call Remove_Imbedded_Commas
		Call Parse_Records_into_Tables
   		END   /* forever */

	records = RR
	Call Lineout CSVfile   /*  close file */ 

	say; say; Say "Number of non-dup records on CSV file (including header) was" records 
	Say
	Return   		


	Call Lineout CSVfile   /*  close file */ 
	records = RR         

	Say "Number of records on CSV file (including header) was" records 
	Say; say; say
	Return

	Remove_Imbedded_Commas:
	/* CHANGE ANY EMBEDDED COMMAS AND DASHES IN ORIG DATA FIELDS TO ; */
	/* THESE FIELDS ARE ENCLOSED IN DOUBLE QUOTES */ 
	/* otherwise the record will be hard to parse and the dashes will be treated as mathematical minus signs */

	  QUOTES = 1 

	  DO UNTIL (QUOTES = 0) 
	    QUOTES = POS('"',DATALINE.RR)       /* left quotes */
 	    IF QUOTES = 0 THEN iterate 
 	    QUOTES2 = POS('"',DATALINE.RR,QUOTES+1)    /* right quotes */
  	    IF QUOTES2 = 0 THEN iterate 
 	    FIELD = SUBSTR(DATALINE.RR,QUOTES+1,QUOTES2-QUOTES-1) 
	    FIELD = TRANSLATE(FIELD,"       []",",.;-+*\()") /* replace strange characters */
 	    If Pos("ON REQ",Field)>0 | left(strip(field),3) = "REQ" then FIELD = "REQUEST"

	     /* rebuild dataline but drop the double quotes around the field */
 	    DATALINE.RR = LEFT(DATALINE.RR,QUOTES-1) ||" "||   FIELD  ||" "|| SUBSTR(DATALINE.RR,QUOTES2+1) 
 	    END  /* DO UNTIL QUOTES = 0 */ 

	  Return  


	Parse_Records_into_Tables:

	 /*  PARSE FIELDS IN EACH RECORD and remove leading and trailing spaces (change values to upper case)*/ 
	 /*  Events field is formatted as Event; Event; Event  */


 	 PARSE UPPER VAR DATALINE.RR ,  
	   SeqNum      ","   ,    
	   Transaction ","   ,
	   ActivityNum ","   ,
	   Event       ","   , 
	   Fname.rr    ","   ,
	   Lname.rr    ","   ,
	   Gender      ","   ,
   	   Age         ","   ,
 	   DOB         ","   ,
 	   email       ","   ,	
	   Primephone  ","   ,
	   Cellphone   ","   ,    /*  cell number  */
	   workphone   ","   ,  
	   Club.rr     ","   ,
 	   Level.rr    ","   ,
	   Partner.rr  ","   ,
	   state.rr    ","   .   /* the ending period ignores any remaining data */ 

	   If left(Transaction,6) \= "ENROLL" & left(Transaction,11) \= "TRANSFER IN"  then do
		Say ">>>>    Look into --" Transaction ", " fname.rr  lname.rr ", " event
		return
		end


   	   Regdt.rr = "06/28/24"   /*  Actual date is no longer needed, but too difficult to remove from code  */

 	   Gender  = Left(gender,1)
           If Gender = "M" then gender.rr = "M";
	   else
	   If Gender = "F" | Gender = "W" then gender.rr = "F";	
	   else  Say "Bad Gender record" rr fname.rr  lname.rr "Gender=" gender 

	/* remove leading and trailing spaces in the name of the player */ 

	   Fname.rr   = strip(Fname.rr)	
	   Lname.rr   = strip(lname.rr)


 	   Name.rr  =   Fname.rr||" "||Lname.rr
	   Name.rr    = translate(Name.rr,"[]","()")  /* convert any parens to square brackets to avoid later confusion */ 

	/* Change any blank partner names from null to a space  */
	   If Length(Partner) = 0 then Partner = " "


		
	  
 /* break apart the Event field.  Recid is used to check for dup registrations .  */

	if pos("OPEN MENS SINGLES",event) > 0 & Gender.rr = "M" then do; 
		event1 = "MS";  Call Check_for_Dups; Call Check_Male_Singles_Conflict
		MS.rr = "YES" ; ms=ms+1;
		end
	else
	if pos("SR MENS SINGLES",event) > 0 & Gender.rr = "M" then do; 
		event1 = "SMS";  Call Check_for_Dups; Call Check_Male_Singles_Conflict
		SMS.rr = "YES" ; sms=sms+1;
		end;
	else
	if pos("OPEN WOMENS SINGLES",event) > 0 & Gender.rr = "F" then do; 
		event1 = "WS";  Call Check_for_Dups;
		WS.rr = "YES"; ws=ws+1;
		end;
	else
	if pos("JUNIOR SINGLES",event) > 0 then do; 
		event1 = "JS";  Call Check_for_Dups; Call Check_Male_Singles_Conflict
		JS.rr = "YES"; js=js+1;
		end;
	else
	if pos("OPEN MENS DOUBLES",event) > 0 & Gender.rr = "M" then do;
		event1 = "MD"; Call Check_for_Dups;
		  MD.rr = "YES";  md=md+1;
		  MDPartner.rr = partner.rr; 
		  end; 
	else
	if pos("JUNIOR DOUBLES",event) > 0 then do;
		event1 = "JD"; Call Check_for_Dups;
		  JD.rr = "YES";  jd=jd+1;
		  JDPartner.rr = partner.rr;  
		  end; 
	else
	if pos("OPEN WOMENS DOUBLES",event) > 0 & Gender.rr = "F" then do;
		event1 = "WD"; Call Check_for_Dups; 
		  WD.rr = "YES";  wd=wd+1;
		  WDPartner.rr = partner.rr;  
		  end; 
	else
	if pos("SR MENS DOUBLES",event) > 0 & Gender.rr = "M" then do; 
		event1 = "SMD"; Call Check_for_Dups;
		  SMD.rr = "YES"; smd=smd+1;
		  SMDPartner.rr = partner.rr;  
		  end; 
	else
	if pos("SR WOMENS DOUBLES",event) > 0 & Gender.rr = "F" then do; 
		event1 = "SWD"; Call Check_for_Dups;
		  SWD.rr = "YES"; swd=swd+1;
		  SWDPartner.rr = partner.rr;  
		  end; 
	else
	if pos("OPEN MIXED",event) > 0 then do;
		event1 = "XD";Call Check_for_Dups;
		XD.rr = "YES"; xd=xd+1;
		XDPartner.rr = partner.rr;  
		end;
	else
	if pos("SR MIXED",event) > 0 then do;
		event1 = "SXD"; Call Check_for_Dups;
		SXD.rr = "YES"; sxd=sxd+1;
		SXDPartner.rr = partner.rr;  
		end;
	else
	if pos("MASTERS",event) > 0 then do;
		event1 = "MMD"; Call Check_for_Dups;
		MMD.rr = "YES"; mmd=mmd+1;
		MMDPartner.rr = partner.rr;  
		end;
	else do;
		Say "Bad event on record" rr   event "   " name.rr 
		
		end
    
	EOF = lname.rr
	if EOF = "" then do;  rr=rr-1; return; end;  /* ignore junk records */


  	  /*  A+ level given to very strong & recent winners */

 	  L1 = left(level.rr,1);  L2 = left(level.rr,2)
	  if l1 = "A" then if l2 = "A+" then level.rr = 8; else level.rr = 7
	  else
	  if l1 = "B" then if l2 = "B+" then level.rr = 6; else level.rr = 5
	  else
	  if l1 = "C" then if l2 = "C+" then level.rr = 4; else level.rr = 3
	  else
	  if l1 = "D" then if l2 = "D+" then level.rr = 2; else level.rr = 1
	  else
	  if l1 = "" then level.rr = 3     /*  default is "C""  */
	  else do; level.rr = 3; say "Bad Skill Level on record" rr  name.rr ; end;


	  /*  change double spaces embedded in name to a single space */		
	  if md.rr = "YES"  then do; partner = MDpartner.rr;  call Remove_Embedded_Double_Space_From_Partner_Name;  MDpartner.rr =  partner ; end; 
	  if wd.rr = "YES"  then do; partner = WDpartner.rr;  call Remove_Embedded_Double_Space_From_Partner_Name;  WDpartner.rr =  partner ; end;  
	  if xd.rr = "YES"  then do; partner = XDpartner.rr;  call Remove_Embedded_Double_Space_From_Partner_Name;  XDpartner.rr =  partner ; end;  
	  if sxd.rr = "YES" then do; partner = SXDpartner.rr; call Remove_Embedded_Double_Space_From_Partner_Name;  SXDpartner.rr = partner ; end;  
	  if smd.rr = "YES" then do; partner = SMDpartner.rr; call Remove_Embedded_Double_Space_From_Partner_Name;  SMDpartner.rr = partner ; end;  
	  if swd.rr = "YES" then do; partner = SWDpartner.rr; call Remove_Embedded_Double_Space_From_Partner_Name;  SWDpartner.rr = partner ; end;   
	  if jd.rr  = "YES" then do; partner = JDpartner.rr;  call Remove_Embedded_Double_Space_From_Partner_Name;  JDpartner.rr  = partner ; end; 
	  if mmd.rr  = "YES" then do;partner = MMDpartner.rr; call Remove_Embedded_Double_Space_From_Partner_Name;  MMDpartner.rr = partner ; end; 

	
	  /*  change regdt from mm/dd/yy to mm/dd/sss  to allow chronological sorting with sequence number rr */
	  parse var regdt.rr mm "/" dd "/" yyyy .
  	  regdt.rr = right(mm,2,"0")||"/"||right(dd,2,"0")||"/"||right(rr,3,"0")  /* regdt is now: mm/dd/seq  */

	
 	  State.rr = Strip(state.rr)
	  if state.rr = "" then State.rr = "MD"
   	  If length(state.rr) <> 2 then say "Bad State Code on record" rr  name.rr

	  Call Clubs 
          
	  Call Build_Entries
	  Return


Check_for_Dups:
	Name_Event = event1||"/"||name.rr	
	do n = 1 to Recid; 
	  if Name_Event <> recid.n then iterate n
	  say "Duplicate Event/Name found.  Please correct this record this record" Name_Event "(record #" rr||")"	
 		  
	  end n; 
	recid = recid+1;  recid.recid = name_Event  /* add to the list of name/events */
	return

	Remove_Embedded_Double_Space_From_Partner_Name:
		if length(partner) > 2 then do
			partner = strip(partner)
			x = 999
			do until x = 0
 				x=pos("  ",partner) 			/* check for embedded spaces */
				if x > 0 then partner = left(partner,x)||Substr(partner,x+2)
				end
			partner = translate(partner,"[]","()")   /* change any parentheses to brackets to avoid later confusion with (club) */
			end;
		return

	Clubs:   
	 	Club.rr  = strip(club.rr)	
  
		      if Left(club.rr,3) = "LOC"         then  club.rr = "LRVN" 
		else  if Word(club.rr,1) = "NONE"        then club.rr = state.rr
	 	else  if Left(Club.rr,3) = "TOW"         then club.rr = "TOWSON" 
	 	else  if Left(club.rr,3) = "CAT" 	 then club.rr = "CAT"  
	 	else  if Word(club.rr,1) = "LRBC"   	 then club.rr = "LRVN"  
		else  if club.rr         = "U OF MD "    then club.rr = "UMD" 
		else  if club.rr         = "NA"    	 then club.rr = state.rr 
		else  if Word(club.rr,1) = "UEAA"        then club.rr = "NYC"   
	 	else  if Word(club.rr,1) = "NOVA"        then club.rr = "NVBC"
	 	else  if Word(club.rr,1) = "NORTHERN"    then club.rr = "NVBC"
		else  if Word(club.rr,1) = "GARRISON"    then club.rr = "GFS"   
	 	else  if Word(club.rr,1) = "ROLAND"      then club.rr = "RPCS"  
	 	else  if Word(club.rr,1) = "MEADOWBROOK" then club.rr = "MAC"  
		else  if Left(club.rr,4) = "CAPI" 	 then club.rr = "CBA" 
		else  if Left(club.rr,10) = "EAST COAST" then club.rr = "ECBC" 
		else  if Pos("COLUMBIA",club.rr) > 0     then club.rr = "COLUMBIA"
		else  if Left(club.rr,4)  = "SILV" 	 then club.rr = "SILVSPR"
		else      club.rr = Word(club.rr,1)

		if club.rr = "" then  club.rr = state.rr

  		return

	Build_Entries:
		If MS.rr = "YES"  then do; event = "MS "; Call Build_Entry; end
		If WS.rr = "YES"  then do; event = "WS "; Call Build_Entry; end
		If SMS.rr= "YES"  then do; event = "SMS"; Call Build_Entry; end
		If JS.rr = "YES"  then do; event = "JS";  Call Build_Entry; end
	 
		If MD.rr =  "YES"  then do; event = "MD "; partner = MDpartner.rr;  Call Build_Entry; end
		If WD.rr =  "YES"  then do; event = "WD "; partner = WDpartner.rr;  Call Build_Entry; end
		If XD.rr =  "YES"  then do; event = "XD "; partner = XDpartner.rr;  Call Build_Entry; end
		If JD.rr =  "YES"  then do; event = "JD "; partner = JDpartner.rr;  Call Build_Entry; end

		If SMD.rr = "YES"  then do; event = "SMD"; partner = SMDpartner.rr; Call Build_Entry; end
	        If SWD.rr = "YES"  then do; event = "SWD"; partner = SWDpartner.rr; Call Build_Entry; end
		If SXD.rr = "YES"  then do; event = "SXD"; partner = SXDpartner.rr; Call Build_Entry; end
		If MMD.rr = "YES"  then do; event = "MMD"; partner = MMDpartner.rr; Call Build_Entry; end   /* Masters */

		return

	Build_Entry:
		Holddate = regdt.rr
		Name.rr = strip(Name.rr)
		entries = entries + 1   
		Entries.entries = left(event,3," ") ||" "|| Holddate || " "|| gender.rr ||" "|| right(level.rr,2,"0") ||" "||Name.rr ||" ("||Club.rr ||")" 
		/*  example of an Emtries record:  SMD 07/07/059 M 03 TAO LI (CBA)  */
		/*                                 12345678901234567890   */
		/*  assume all doubles partners are unregistered  */
                if pos("D",event) > 0 then Entries.entries = Entries.entries || " / "|| strip(Partner) || " (UNREG)"

		return


Check_Male_Singles_Conflict:	
  	/* Males can only play in one singles event (either Juniors, Seniors, or Open)  */
	/* loop thru all entries looking for other singles events for the male player */

	if gender.rr <> "M" then return

	do n = 1 to Recid-1; 
	  	previous_event = left(Entries.n,3)
	  	if previous_event = "MS "| previous_event = "JS "| prevous_event = "SMS" &  if substr(Entries.n,15,1) = "M" then do
			  L= length(Name.rr)
			  if Name.rr = substr(Entries.n,20,L) then say name.rr "cannot register in both" event1 "and" previous_event
			  end
	 	end n; 

	return

Add_Partner_Information_To_Doubles_Entries:
	/* 	Search thru entries made in the routine above. Provide either club name or UNREG for partner.
	   	Update level with the team value (or double first player for UNREG partners   */



	Do e = 1 to entries
		parse Var Entries.e event.e regdt.e gender.e level.e name.e "(" club.e " / " partner.e "(" partnerclub.e  ")" .

		if event.e = "ZZZ" then iterate e
		if Pos("D",event.e) = 0 then iterate e  		 /* skip if singles */
		if Pos("UNREG",partnerclub.e) = 0  then iterate e  	 /* skip if already resolved partner */
		name.e = strip(name.e); partner.e = strip(partner.e)     /* remove trailing and leading spaces */
		event.e = left(event.e,3," ")
		hit = 0

		do ee = 1 to entries
			if e = ee then iterate ee

			parse Var Entries.ee event.ee regdt.ee gender.ee level.ee name.ee "(" club.ee " / " partner.ee "(" partnerclub.ee ")" .
			if Pos("D",event.ee) = 0 then iterate ee  		 /* skip if singles */
                  
			name.ee = strip(name.ee);    partner.ee = strip(partner.ee)
		 	event.ee = left(event.ee,3," ")

			if partner.e = name.ee & event.e = event.ee then do
				hit = 1
                                If pos("X",event.ee) > 0 then do;    /* verify mixed doubles partners are not the same gender */
				if gender.ee = gender.e then say "Mixed Doubles partners must be different genders" Name.ee  "and" Name.e
				end

				if partner.ee <> name.e then do; 
				     say "Partner spelling error for" event.e||"," name.e||"," name.ee;
	     		 	     iterate ee 			    	
			            end 
				else do
					level.e  = level.e + level.ee
					club.e  =  "("||club.e    /* players club */
					club.ee =  "("||club.ee   /* partners club */


					Entries.e  = left(event.e,3) ||" "|| regdt.e ||" "|| gender.e ||" "|| right(level.e,2,"0") ||" "|| Name.e ||" "||Club.e  " / "||Partner.e||" "||club.ee	
 					Entries.ee  = "ZZZ 99/99/999 00"   /* replaces 2nd record for duplicates such as  Bob/John  and   John/Bob and will be ignored later */
					end	
				end			
			end ee


			if hit = 0 then do

				level.e = level.e * 2
				club = "(UNREG)"


				Entries.e  = left(event.e,3) ||" "|| regdt.e ||" "|| gender.e ||" "|| right(level.e,2,"0") ||" "|| Name.e ||" ("||Club.e || " / " || Partner.e || " " || club
				end
		end e
	return




         		



 
Sort_Entries_By_Event_and_Regdt: 
	
	/* columns                  123456789012345678  columns 11-13 are original file sequence number*/ 
	/* sample    Entries.ee  = "SMD 07/11/068 M 03 YONG TANG (NVBC) / JIE CHEN (UNREG)             */


	/*  First: Give teams with UNREG partners or REQUEST a bigger seqnum when building Seedings */
	say; say  "Are you building seedings? (Y/N)"
	parse upper pull answer
	if left(answer,1) = "Y" then do		
	    do ee = 1 to entries
	 	 If pos("REQ",entries.ee)>0 then do		
	 	     	seqnum = substr(entries.ee,11,3)+650     /* move to bottom of seedings */
	      		entries.ee = left(entries.ee,10)||seqnum||substr(entries.ee,14)
			end
	  	else
	  	If pos("UNREG",entries.ee)>0 | pos("TBD",entries.ee)>0 then do
	 	     	seqnum = substr(entries.ee,11,3)+400    /* move to near the bottom of seedings */
	      		entries.ee = left(entries.ee,10)||seqnum||substr(entries.ee,14)
			end
	 	 end ee
	    end 	/* end of adjusting seqnums for eventual seedings */


    	Do ee = 1 to entries-1
		/*  bubble sort by event (cols 1-3), seqnum (col 11-13) */		
		do ii = ee+1 to entries
			key1 = left(entries.ee,3)||substr(entries.ee,11,3)  
			key2 = left(entries.ii,3)||substr(entries.ii,11,3)  
			if key1 > key2 then do	 /* swap them */		
		    	  swap_area  = entries.ee
			  entries.ee = entries.ii
			  entries.ii = swap_area
			  end
		   	end ii 
		end ee


	x = 0  /* count non-ZZZ entries.e and reset value of the counter called 'Entries'  */
	do e = 1 to entries;  
		if left(entries.e,3) = "ZZZ" then do; x = x+1; end    
		end e
	entries = entries - x  
     
    	return

     
Create_HTML_for_Entries_so_Far:

	current_Event = "   "
	htmlfile = csvdir||"Entries_so_far.html"		
	call lineout htmlfile,,1   /* position file at the start of line 1 */
	Call lineout htmlfile,"<html>"	
	Call lineout htmlfile,'<META HTTP-EQUIV="PRAGMA" CONTENT="NO-CACHE">'
	color = '<B><a><font face="Times New Roman" color="Red">'
say "Enter As Of Date / time  (ex: 14 Jul 2024 2:53pm)"
parse pull datetime 
	entries_title = color||"Registered Entries as of" datetime " (reload page if your data does not appear)</a></B><br>"
	Call lineout htmlfile,entries_title
	color = '<br><a><font face="Times New Roman" color="Black">'
	Call lineout htmlfile,color||"Entries are sorted by registration date/time (PAID Players given preference)"
	Call lineout htmlfile,"<br>If 2 teams register on the same day, the team that registered first is given preference."
	Call lineout htmlfile,"<br><br>A week before the tournament, teams with UNREG or REQUEST players will drop to the bottom." 

	Call lineout htmlfile,'<body bgcolor="#99FFFF">'


	do ee = 1 to Entries
	/*  say entries.ee   for testing  */
		if left(Entries.ee,3) = "ZZZ" then leave ee       /* end of file */
		parse var Entries.ee event regdt gender level player1 " / " player2 

		if event <> current_event then do	
				if Event = "MS " then  Title = "Men's Singles - first 32 entries will play"   
		   	else	if Event = "MD " then  Title = "Men's Doubles - first 32 entries will play"
		   	else	if Event = "WS " then  Title = "Women's Singles - first 32 entries will play"     	
		   	else	if Event = "WD " then  Title = "Women's Doubles - first 32 entries will play"    	
			else	if Event = "XD " then  Title = "Open Mixed Doubles - first 32 entries will play" 
		   	else	if Event = "SMS" then  Title = "Senior (40+) Men's Singles - first 16 entries will play"
		   	else	if Event = "SWD" then  Title = "Senior (40+) Women's Doubles - first 16 entries will play"
		   	else	if Event = "SMD" then  Title = "Senior (40+) Men's Doubles - first 16 entries will play"
		   	else	if Event = "SXD" then  Title = "Senior (40+) Mixed Doubles - first 16 entries will play"
		   	else	if Event = "MMD" then  Title = "Master (60+) Doubles - first 16 entries will play"
		   	else	if Event = "JS"  then  Title = "Junior Singles - first 16 entries will play"
		   	else	if Event = "JD"  then  Title = "Junior Doubles - first 16 entries will play"			
			else   		               Title = "Problem - bad event" Entries.ee

			if event = "MD " | event = "MS " | event = "XD " | event = "WS " | event = "WD " then cutoff = 32; else cutoff = 16

			EventTitle = '<br><br><B><font face="Times New Roman" color="Blue">'||Title||'</font></B><br>'
			Call lineout htmlfile,eventTitle  	
			current_event = event
			ECT = 0
			end

		ect = ect + 1

		If ect = cutoff+1 then call lineout htmlfile,"<br>==== Waiting list (if all players have registered partners) ===="
 
		entry = right(ect,2) player1
		if Pos("D",event) > 0 then entry = entry " / " player2 
	
		if ect > cutoff then entries.ee = entries.ee || ",(wait list)"  /* modify entry for team on wait list */

		entry = '<br><font face="COURIER NEW">'||entry  
		call lineout htmlfile,entry    /* write output line */
		end ee	


	call lineout htmlfile,"</body>"
	call lineout htmlfile     /* close output file */
	Say; SAY "Entries can be found in" htmlfile "and should be copied to the web using CyberDuck."
	Say

	return


Create_Seedings:
   	/* open output file */
	txtfile = csvdir||"Seedings.txt"  	
	call lineout txtfile,,1   /* position file at the start of line 1 */

 	ect = 0; seeds. = "bye" ; clubs. = ""     /* initialize Seeds. array to value of "bye" */
	do ee = 1 to entries
		new_event = left(entries.ee,3)  
		if ee = 1 then  event = new_event

		if event <> new_event  then do   /* writes 'ect' records to text file */
				call Sort_Event_by_Level
 				call Write_seedings_to_TXT_File	
				/* reset counters for next event */
 				ect = 0; seeds. = "bye"; clubs. = ""		
				event = new_event
				end

		ect = ect + 1   

		/*  create a variable Clubs.ect with both clubs for doubles or just the singles club  */
		if pos("D",event) > 0 then do    	/* doubles */
			parse var entries.ee event  regdt  gender level  name1 " (" club1 ")" . " / " name2 " (" club2 ")" .
			Seeds.ect = entries.ee
			Clubs.ect = Left(Club1,5) || Left(Club2,5)
			end
		else	do				/* singles */
			parse var entries.ee event  regdt  gender level  name1 " (" club1 ")" . 
			Seeds.ect = entries.ee
			Clubs.ect = Left(Club1,5) 
			end			
 	
		/* process final event after reading final record */
		if ee = entries then do
			if ect > 0 then do
				call Sort_Event_by_Level
 				call Write_seedings_to_TXT_File

				end
			end
		end ee

		/* close output file */
		call lineout txtfile    

		say "When registration closes, the Seedings found in" txtfile "should be copied" 
		SAY "to the Event spreadsheets 'Seeds' tab after closely inspecting and adjusting them."
		Say 
		SAY "Then examine the 'A' tab of the spreadsheet to make any final adjustments"
		say
	return
	

	Sort_Event_by_Level:
		if event = "MD " | event = "MS " | event = "XD " | event = "WS " | event = "WD " then cutoff = 32; else cutoff = 16

	/*    The next line is used for a draw of 8 entries.  Remove if unneeded  */
		if event = "SWD " | event = "JD  "  | event = "SMS " then cutoff = 8    /* smaller events this year */

		sortend = min(ect,cutoff) /* do not sort waiting list records */
		/* Sample Entries.ee  = "SMD 07/11/068 M 03 YONG TANG (NVBC) / JIE CHEN (UNREG)  */
		/* columns               123456789012345678  */ 
     
		/* Bubble sort records for the event based on Team skill Level */
		do ss = 1 to sortend - 1  
			key1 = substr(seeds.ss,17,2)	/* skill level value of 00-14 found in columns 17-18 of Entries.ee */
			do ii = ss+1 to sortend		
				key2 = substr(seeds.ii,17,2)
				if key1 < key2 then call Swap_seeds
		   		end ii 
			end ss	
		
		Call Adjust_First_Round_Matches   /* to prevent the same clubs from playing */

 		/* title lines for the new event  */
		EventTitle = event||" Draw  as of: "  Date("N")||" (Note: players on the wait list have not been seeded)" 
		Call lineout txtfile," "            /* blank line */
		Call lineout txtfile,EventTitle     /* event heading  */
		Call lineout txtfile," "            /* blank line */	
		/* data lines written by Create_seedings routine */
    		return		


		Swap_seeds:  
		    	 swap_area = seeds.ss
		 	 seeds.ss  = seeds.ii
		 	 seeds.ii  = swap_area
			 /* swap the clubs. values as well */	
		    	 swap_area = clubs.ss
			 clubs.ss = clubs.ii
			 clubs.ii = swap_area
			 key1 = key2
			 return


		Adjust_First_Round_Matches:
 			/* Prevent first round matches between same clubs by checking 1st half of draw against 2nd half */
			do low = cutoff%2 to 1 by -1   /* start at midpoint and work back to 1 */
				ii = cutoff+1 - low      /* value in 2nd half of draw  */
				if clubs.low <> clubs.ii then iterate low   /* different clubs, move to next player in first half */	
				/* otherwise, if the clubs are the same, then start scrolling down until a different club is found */
				/*  note: there is a chance that the #1 player and the #32 player will be from same club, so eyeball the final brackets carefully */
			  	do ss = ii+1 to cutoff
					if clubs.low = clubs.ss then iterate ss   /* same club again, scroll down */
					/* found a different club! Swap it with original club in 2nd half */
					call Swap_seeds
					leave ss
					end ss
				end low						
			return


	Write_Seedings_to_TXT_File:
		do ss = 1 to max(cutoff,ect)  

			if left(seeds.ss,3) = "bye" then entry = "bye" 
			else
			if pos("D",event) > 0 then do     	/* doubles */
				parse var seeds.ss event regdt gender level  name1 " (" club01 ")" . " / " name2 " (" club02 ")" . 
				entry = strip(name1) || " (" || club01 ||") / " || strip(name2) || " (" || club02 || ")"
				end
			else	if pos("S",event) > 0 then do     	/* Singles */
				parse var seeds.ss event regdt gender level  name1 " (" club01 ")" .  
				entry = strip(name1) || " (" || club01 || ")"

				end

			if ss > cutoff then entry = entry || " (wait list)"  	
			call lineout txtfile,Entry
			end ss
		return
	

Write_Alphabetic_Registration_list_for_Sunday:
     	Day = "Sunday" 
	dayct = 0   
	DAYlist. = ""
 	do ee = 1 to Entries

		 parse var entries.ee  event  .  .  . name1 "(" . " / " name2 "(" .  
	
		/* Sunday events (ignore if not one of the following events) */	
		if \(event = "XD" | event = "MD" | event = "WS" | event = "WD") then iterate ee	
		name = name1; call Last_name_first; name1 = name
		name = name2; call Last_name_first; name2 = name			
		hit = 0	
		do dd = 1 to dayct	
			if daylist.dd = name1 then do; hit = 1; leave dd; end		
			end dd
	     	if hit = 0 then do; dayct = dayct + 1; daylist.dayct = name1; end	

		if pos("D",event) > 0 then do    /* doubles */
		    hit = 0
		    do dd = 1 to dayct	
			  if daylist.dd = name2 then do; hit = 1; leave dd; end		
			  end dd
	  	    if hit = 0 then do
				dayct = dayct + 1
				daylist.dayct = name2
				end 
	  	    end  /* doubles */
		end ee
/*	do dd = 1 to dayct; say right(dayct,2)||": "||daylist.dd;  end	*/
 	Call SORT_DAY_LIST
	Call WRITE_DAY_FILE  
	Return


	Last_name_first:
		wds = words(name)
		if wds > 1 then name = subword(name,wds,1)||", "||subword(name,1,wds-1)
		return


	SORT_DAY_LIST:	
	   Do ii = 1 to DAYct-1
		/*  bubble sort */
		Do jj = ii+1 to DAYct
			If DAYlist.ii > DAYlist.jj then do
				Swap_area = DAYlist.ii
				DAYlist.ii = DAYlist.jj 
				DAYlist.jj = Swap_area
				End
			End jj
		End ii
	   Return


	WRITE_DAY_FILE:
		txtfile = csvdir||DAY"_List.txt"		
		call lineout txtfile,,1   /* position file at the start of line 1 */
		title = DAY "players"
		call lineout txtfile,title        /* write title line */
  		call lineout txtfile," "		/* and then a blank line */
		do dd = 1 to DAYct
			call lineout txtfile,DAYlist.dd     /* write output line */		
			end dd
		call lineout txtfile     /* close output file */
		SAY; SAY DAY "Player List in:" txtfile	
		Return


Write_Alphabetic_Registration_list_for_Saturday:
     	DAY = "Saturday"   
	dayct = 0   
	DAYlist. = ""
 	do ee = 1 to Entries

		parse var entries.ee  event  .  .  . name1 "(" . " / " name2 "(" .

		/* keep Saturday events (mens/womens open singles and doubles) */	
		if (event = "XD" | event = "MD" | event = "WS" | event = "WD") then iterate ee
		name = name1; call Last_name_first; name1 = name
		name = name2; call Last_name_first; name2 = name		
		hit = 0	
		do dd = 1 to dayct	
			if daylist.dd = name1 then do; hit = 1; leave dd; end		
			end dd
	     	if hit = 0 then do; dayct = dayct + 1; daylist.dayct = name1; end	

		if pos("D",event) > 0 then do    /* doubles */
		    hit = 0
		    do dd = 1 to dayct	
			  if daylist.dd = name2 then do; hit = 1; leave dd; end		
			  end dd
	  	    if hit = 0 then do
				dayct = dayct + 1
				daylist.dayct = name2
				end 
	  	    end  /* doubles */
		end ee
 	Call SORT_DAY_LIST
	Call WRITE_DAY_FILE  
	Return
