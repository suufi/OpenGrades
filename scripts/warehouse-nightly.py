#!/usr/bin/env python3
"""Sends class data from the MIT Data Warehouse to OpenGrades.

Runs nightly on a machine w/ necessary files.

    warehouse-nightly.py --retries 3                 terms that are on or coming up
    warehouse-nightly.py --terms 2027FA --dry-run    show what would change

The warehouse needs Oracle's own client. On Linux its folder has to be on
LD_LIBRARY_PATH, on a Mac set ORACLE_LIB_DIR.

The config file (chmod 600) is JSON:
    {"warehouse_user": "", "warehouse_password": "", "url": "https://.../api/warehouse-sync", "secret": ""}
"""
import argparse
import gzip
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta

import oracledb

WAREHOUSE = "(DESCRIPTION=(CONNECT_TIMEOUT=60)(ADDRESS=(PROTOCOL=TCP)(HOST=warehouse.mit.edu)(PORT=1521))(CONNECT_DATA=(SID=DWRHS)))"
DEFAULT_CONFIG = "~/.config/opengrades-warehouse.json"
DAYS_AHEAD = 75
RETRY_SECONDS = 600
REQUEST_TIMEOUT = 300
QUERY_TIMEOUT_MS = 300_000

TERMS_SQL = """
select TERM_CODE, to_char(TERM_START_DATE, 'YYYY-MM-DD') STARTS, to_char(TERM_END_DATE, 'YYYY-MM-DD') ENDS
from ACADEMIC_TERMS where TERM_END_DATE >= sysdate - 1 order by TERM_START_DATE
"""

CATALOG_SQL = """
select SUBJECT_ID, ACADEMIC_YEAR, SUBJECT_TITLE, SUBJECT_DESCRIPTION, PREREQUISITES,
  LECTURE_UNITS, LAB_UNITS, DESIGN_UNITS, PREPARATION_UNITS, TOTAL_UNITS, IS_VARIABLE_UNITS,
  GRADE_RULE_DESC, GRADE_TYPE_DESC, HGN_CODE, GIR_ATTRIBUTE, COMM_REQ_ATTRIBUTE, HASS_ATTRIBUTE, TERM_DURATION,
  IS_OFFERED_THIS_YEAR, IS_OFFERED_FALL_TERM, IS_OFFERED_IAP, IS_OFFERED_SPRING_TERM, IS_OFFERED_SUMMER_TERM,
  JOINT_SUBJECTS, MEETS_WITH_SUBJECTS, EQUIVALENT_SUBJECTS, FALL_INSTRUCTORS, SPRING_INSTRUCTORS,
  STATUS_CHANGE, ON_LINE_PAGE_NUMBER
from CIS_COURSE_CATALOG where ACADEMIC_YEAR = :year order by SUBJECT_ID
"""

# The order decides the order of the times in a class's schedule
OFFERED_SQL = """
select SUBJECT_ID, SECTION_ID, IS_MASTER_SECTION, IS_LECTURE_SECTION, IS_RECITATION_SECTION, IS_LAB_SECTION,
  IS_DESIGN_SECTION, MEET_TIME, MEET_PLACE, RESPONSIBLE_FACULTY_NAME, NUM_ENROLLED_STUDENTS
from SUBJECT_OFFERED where TERM_CODE = :term
order by IS_LECTURE_SECTION desc, IS_RECITATION_SECTION desc, IS_LAB_SECTION desc, SECTION_ID, SUBJECT_ID, MEET_TIME, MEET_PLACE
"""


class GiveUp(Exception):
    """A problem that trying again won't fix."""


def log(message):
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}", flush=True)


def today():
    return date.today()


def read_config(path):
    path = os.path.expanduser(path)
    if os.stat(path).st_mode & 0o077:
        raise GiveUp(f"{path} holds passwords. Run: chmod 600 {path}")
    with open(path) as file:
        config = json.load(file)
    missing = [key for key in ("warehouse_user", "warehouse_password", "url", "secret") if not config.get(key)]
    if missing:
        raise GiveUp(f"{path} is missing {', '.join(missing)}")
    if re.search(r"\s", config["secret"]):
        raise GiveUp(f"The secret in {path} has a space or a line break in it")
    if not re.match(r"https://|http://(localhost|127\.0\.0\.1)[:/]", config["url"]):
        raise GiveUp("The url has to start with https://")
    return config


def pick_terms(terms, day):
    """Fall, IAP and spring terms that haven't ended and start soon."""
    latest_start = (day + timedelta(days=DAYS_AHEAD)).isoformat()
    return [
        code for code, starts, ends in terms
        if re.fullmatch(r"\d{4}(FA|JA|SP)", code) and ends >= day.isoformat() and starts <= latest_start
    ]


def query(connection, sql, **binds):
    with connection.cursor() as cursor:
        cursor.arraysize = 1000
        cursor.execute(sql, binds)
        columns = [column[0] for column in cursor.description]
        return [dict(zip(columns, row)) for row in cursor.fetchall()]


def read_warehouse(config, wanted):
    """The terms to send, the catalogs by year and the schedules by term."""
    with oracledb.connect(
        user=config["warehouse_user"], password=config["warehouse_password"], dsn=WAREHOUSE
    ) as connection:
        connection.call_timeout = QUERY_TIMEOUT_MS
        terms = wanted or pick_terms(
            [(row["TERM_CODE"], row["STARTS"], row["ENDS"]) for row in query(connection, TERMS_SQL)], today()
        )
        catalogs = {year: query(connection, CATALOG_SQL, year=year) for year in sorted({term[:4] for term in terms})}
        for year in [year for year, rows in catalogs.items() if not rows]:
            del catalogs[year]
        for term in [term for term in terms if term[:4] not in catalogs]:
            log(f"Skipping {term}, which has no catalog yet")
        terms = [term for term in terms if term[:4] in catalogs]
        return terms, catalogs, {term: query(connection, OFFERED_SQL, term=term) for term in terms}


def send(config, payload):
    request = urllib.request.Request(
        config["url"],
        data=gzip.compress(json.dumps(payload).encode()),
        headers={
            "Authorization": f"Bearer {config['secret']}",
            "Content-Type": "application/json",
            "Content-Encoding": "gzip",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT) as response:
            data = json.load(response)["data"]
            return data["mode"], data["summary"]
    except urllib.error.HTTPError as error:
        try:
            message = json.load(error)["message"]
        except (http.client.HTTPException, ValueError, KeyError, TypeError):
            message = error.reason
        problem = f"The site answered {error.code}: {message}"
        raise (GiveUp if error.code in (400, 401, 404, 405, 413) else RuntimeError)(problem) from None
    except (http.client.HTTPException, ValueError, KeyError, TypeError) as error:
        raise RuntimeError(f"The site's answer could not be read: {error!r}") from None


def run(config, args):
    terms, catalogs, offered = read_warehouse(config, args.terms)
    # With no terms, the site still records that the run worked
    log(f"Sending {', '.join(terms)}" if terms else "No terms are on or coming up")
    mode, summary = send(config, {
        "terms": terms,
        "catalogs": catalogs,
        "offered": offered,
        "dryRun": args.dry_run,
        "allowManyChanges": args.allow_many_changes,
        "fillGaps": args.fill_gaps,
    })
    if mode == "off" and not args.dry_run:
        log("The sync is off on the site, so nothing was saved")
        return
    if args.dry_run:
        log("Dry run, so nothing was saved. It would change:")
    log(summary or "Nothing worth reporting")


def term_list(value):
    terms = value.upper().split(",")
    if not all(re.fullmatch(r"\d{4}(FA|JA|SP)", term) for term in terms):
        raise argparse.ArgumentTypeError("terms look like 2027SP or 2027JA,2027SP")
    return terms


def main(argv=None):
    parser = argparse.ArgumentParser(description="Sends class data from the MIT Data Warehouse to OpenGrades.")
    parser.add_argument("--config", default=DEFAULT_CONFIG)
    parser.add_argument("--terms", type=term_list, help="instead of the terms that are on or coming up")
    parser.add_argument("--dry-run", action="store_true", help="only show what would change")
    parser.add_argument("--allow-many-changes", action="store_true",
                        help="save changes to what is offered even when there are suspiciously many")
    parser.add_argument("--fill-gaps", action="store_true",
                        help="also add missing teachers and open classes that were left closed, for past terms")
    parser.add_argument("--retries", type=int, default=0, help="times to try again, ten minutes apart")
    args = parser.parse_args(argv)

    try:
        config = read_config(args.config)
        oracledb.init_oracle_client(lib_dir=os.environ.get("ORACLE_LIB_DIR"))
        for attempts_left in range(args.retries, -1, -1):
            try:
                run(config, args)
                return 0
            except (oracledb.Error, OSError, RuntimeError) as error:
                log(f"Failed: {error}")
                if attempts_left:
                    time.sleep(RETRY_SECONDS)
    except (GiveUp, OSError, ValueError, oracledb.Error) as error:
        log(f"Failed: {error}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
