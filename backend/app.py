import os, json, re, subprocess, tempfile, shutil, time, threading, random, string, secrets, hashlib, smtplib
from email.message import EmailMessage
from pathlib import Path
from datetime import datetime, timedelta, timezone
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_jwt_extended import JWTManager, jwt_required, create_access_token, get_jwt_identity
from flask_sqlalchemy import SQLAlchemy
from werkzeug.security import generate_password_hash, check_password_hash
import requests
from dotenv import load_dotenv
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

try:
    import psutil  # optional: enables real peak-memory measurement per run
except ImportError:
    psutil = None

BASE=Path(__file__).resolve().parent
load_dotenv(BASE / '.env')

def utc_now_naive():
    """Current UTC time as a naive datetime for the existing SQLite columns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
app=Flask(__name__)
app.config['SQLALCHEMY_DATABASE_URI']=os.getenv('DATABASE_URL',f"sqlite:///{BASE/'assignment_evaluator.db'}")
app.config['SQLALCHEMY_TRACK_MODIFICATIONS']=False
app.config['JWT_SECRET_KEY']=os.getenv('JWT_SECRET_KEY','dev-secret-change-me')
# Previously the access token expired after 15 minutes (the library default) with
# no refresh/redirect handling in the frontend, so any session older than that
# would silently break navigation. A same-day session is more appropriate for a
# classroom demo/assignment workflow.
app.config['JWT_ACCESS_TOKEN_EXPIRES']=timedelta(hours=12)
CORS(app); db=SQLAlchemy(app)
jwt=JWTManager(app)

# ---- Password-reset email (real SMTP delivery) ----------------------
# The reset flow is deliberately email-only: the server never exposes the
# OTP in an API response or in the browser. Configure SMTP in .env (for
# example, Gmail SMTP + an App Password) before using Forgot Password.
SMTP_HOST=os.getenv('SMTP_HOST','smtp.gmail.com')
SMTP_PORT=int(os.getenv('SMTP_PORT','587'))
SMTP_USER=os.getenv('SMTP_USER','')
SMTP_PASSWORD=os.getenv('SMTP_PASSWORD','')
SMTP_FROM=os.getenv('SMTP_FROM') or SMTP_USER
FRONTEND_URL=os.getenv('FRONTEND_URL','http://localhost:5173').rstrip('/')
SMTP_CONFIGURED=bool(SMTP_USER and SMTP_PASSWORD)

def send_reset_code_email(to_email,code):
    if not SMTP_CONFIGURED:
        raise RuntimeError('Password-reset email is not configured. Set SMTP_USER and SMTP_PASSWORD in backend/.env.')
    msg=EmailMessage()
    msg['Subject']='Your AI Assignment Evaluator password reset code'
    msg['From']=SMTP_FROM; msg['To']=to_email
    msg.set_content(
        "Hello,\n\n"
        "We received a request to reset your AI Assignment Evaluator password.\n\n"
        f"Your 6-digit verification code is: {code}\n\n"
        "This code expires in 10 minutes and can only be used once.\n"
        "If you did not request a password reset, you can safely ignore this email."
    )
    # STARTTLS is the standard Gmail submission flow on port 587.
    with smtplib.SMTP(SMTP_HOST,SMTP_PORT,timeout=15) as s:
        s.ehlo()
        s.starttls()
        s.ehlo()
        s.login(SMTP_USER,SMTP_PASSWORD)
        s.send_message(msg)

# flask-jwt-extended's default error responses use a "msg" key. The rest of this
# API (and the frontend) standardizes on "error", so normalize these too --
# otherwise an expired/missing/invalid token produced a response the frontend
# couldn't read, which showed up as a blank or broken screen when navigating.
@jwt.unauthorized_loader
def _jwt_unauthorized(reason): return jsonify({'error':'Please sign in to continue.'}),401
@jwt.invalid_token_loader
def _jwt_invalid(reason): return jsonify({'error':'Your session is invalid. Please sign in again.'}),401
@jwt.expired_token_loader
def _jwt_expired(header,payload): return jsonify({'error':'Your session has expired. Please sign in again.'}),401

class User(db.Model):
    id=db.Column(db.Integer,primary_key=True); name=db.Column(db.String(120),nullable=False)
    email=db.Column(db.String(180),unique=True,nullable=False); password=db.Column(db.String(255),nullable=False)
    role=db.Column(db.String(20),nullable=False)
    # "Forgot password" support, in two stages, each hashed (SHA-256) rather
    # than stored raw -- same principle as the password hash above, so a DB
    # leak alone can't be used to reset an account or replay an old code:
    #   1. otp_hash/otp_expires -- the 6-digit code emailed to the user.
    #      Single use: cleared the moment it's verified.
    #   2. reset_token_hash/reset_token_expires -- issued only AFTER the code
    #      is verified, and is what the final "set new password" call
    #      actually checks. Keeps the raw OTP from being replayable against
    #      the password-set endpoint after it's already been used once.
    otp_hash=db.Column(db.String(64),nullable=True)
    otp_expires=db.Column(db.DateTime,nullable=True)
    reset_token_hash=db.Column(db.String(64),nullable=True)
    reset_token_expires=db.Column(db.DateTime,nullable=True)
class Classroom(db.Model):
    """
    A teacher's class/section -- the Google-Classroom-style container that
    students join with a short code and that assignments are posted into.
    Named `Classroom` (table `classroom`) rather than `Class` purely to avoid
    any confusion with the Python keyword; it has nothing to do with it.
    """
    id=db.Column(db.Integer,primary_key=True); name=db.Column(db.String(150),nullable=False)
    section=db.Column(db.String(100),default='')
    teacher_id=db.Column(db.Integer,db.ForeignKey('user.id'),nullable=False)
    join_code=db.Column(db.String(12),unique=True,nullable=False)
    created_at=db.Column(db.DateTime,default=datetime.utcnow)

class ClassEnrollment(db.Model):
    """A student's membership in one Classroom, created when they join with a code."""
    id=db.Column(db.Integer,primary_key=True)
    class_id=db.Column(db.Integer,db.ForeignKey('classroom.id'),nullable=False)
    student_id=db.Column(db.Integer,db.ForeignKey('user.id'),nullable=False)
    created_at=db.Column(db.DateTime,default=datetime.utcnow)
    __table_args__=(db.UniqueConstraint('class_id','student_id',name='ux_enrollment_once'),)

class Assignment(db.Model):
    id=db.Column(db.Integer,primary_key=True); title=db.Column(db.String(200),nullable=False)
    description=db.Column(db.Text,nullable=False); teacher_id=db.Column(db.Integer,db.ForeignKey('user.id'),nullable=False)
    class_id=db.Column(db.Integer,db.ForeignKey('classroom.id'),nullable=True)
    active=db.Column(db.Boolean,default=True); created_at=db.Column(db.DateTime,default=datetime.utcnow)
    due_date=db.Column(db.DateTime,nullable=True); attempt_version=db.Column(db.Integer,default=1,nullable=False)
class TestCase(db.Model):
    id=db.Column(db.Integer,primary_key=True); assignment_id=db.Column(db.Integer,db.ForeignKey('assignment.id'),nullable=False)
    input_data=db.Column(db.Text,default=''); expected=db.Column(db.Text,nullable=False)
class Rubric(db.Model):
    id=db.Column(db.Integer,primary_key=True); assignment_id=db.Column(db.Integer,db.ForeignKey('assignment.id'),nullable=False)
    name=db.Column(db.String(100),nullable=False); description=db.Column(db.Text,nullable=False); marks=db.Column(db.Float,nullable=False)
class Submission(db.Model):
    id=db.Column(db.Integer,primary_key=True); assignment_id=db.Column(db.Integer,db.ForeignKey('assignment.id'),nullable=False)
    student_id=db.Column(db.Integer,db.ForeignKey('user.id'),nullable=False); language=db.Column(db.String(30),nullable=False)
    code=db.Column(db.Text,nullable=False); status=db.Column(db.String(30),default='evaluated'); ai_score=db.Column(db.Float,default=0)
    assignment_version=db.Column(db.Integer,default=1,nullable=False)
    final_score=db.Column(db.Float); feedback=db.Column(db.Text,default=''); evaluation=db.Column(db.Text,default='{}')
    teacher_comment=db.Column(db.Text,default=''); created_at=db.Column(db.DateTime,default=datetime.utcnow)
    # Set only when the workspace itself auto-submitted this attempt because
    # the student switched tabs / left fullscreen 3 times (a proctoring
    # strike-out), never for a normal manual Submit click. Surfaced to the
    # teacher on the roster/submission views and folded into the AI feedback
    # so the evaluation record itself notes the possible malpractice.
    flag_reason=db.Column(db.Text,nullable=True)

class Finish(db.Model):
    """
    Marks that a student has explicitly ended their attempt at an assignment
    (via the "Finish Test" button) -- this is now the ONLY thing that locks
    them out of re-entering, not merely having submitted. A student can
    Submit as many times as they want to iterate on failing test cases;
    only the most recent Submission at the moment they Finish is what the
    teacher sees. Leaving the page any other way (browser back, clicking a
    nav link) does not create a row here, so they can freely come back.
    """
    id=db.Column(db.Integer,primary_key=True)
    assignment_id=db.Column(db.Integer,db.ForeignKey('assignment.id'),nullable=False)
    student_id=db.Column(db.Integer,db.ForeignKey('user.id'),nullable=False)
    assignment_version=db.Column(db.Integer,nullable=False)
    created_at=db.Column(db.DateTime,default=datetime.utcnow)

LANGS={
 'python':('Python','.py',None,['python','{src}']),
 'c':('C','.c',['gcc','{src}','-O2','-std=c11','-o','{exe}'],['{exe}']),
 'cpp':('C++','.cpp',['g++','{src}','-O2','-std=c++17','-o','{exe}'],['{exe}']),
 'java':('Java','.java',['javac','{src}'],['java','-cp','{dir}','Main']),
 'javascript':('JavaScript','.js',None,['node','{src}'])
}

# Human-readable setup instructions surfaced to the user when a required
# compiler/runtime isn't installed on the machine running the backend
# (this previously showed up as a raw "[WinError 2] ..." message).
TOOL_INSTALL_HINTS={
 'c':"Install a C compiler (gcc). Windows: install MSYS2 (https://www.msys2.org), "
     "then run \"pacman -S mingw-w64-ucrt-x86_64-gcc\" inside the MSYS2 UCRT64 terminal "
     "and add its bin folder (e.g. C:\\msys64\\ucrt64\\bin) to your PATH. "
     "macOS: run \"xcode-select --install\". Linux: \"sudo apt install build-essential\".",
 'cpp':"Install a C++ compiler (g++). Windows: install MSYS2 (https://www.msys2.org), "
       "then run \"pacman -S mingw-w64-ucrt-x86_64-gcc\" inside the MSYS2 UCRT64 terminal "
       "and add its bin folder (e.g. C:\\msys64\\ucrt64\\bin) to your PATH. "
       "macOS: run \"xcode-select --install\". Linux: \"sudo apt install build-essential\".",
 'java':"Install a JDK (javac/java). Windows/macOS/Linux: install Eclipse Temurin "
        "from https://adoptium.net and make sure its bin folder is on your PATH.",
 'javascript':"Install Node.js from https://nodejs.org and make sure it's on your PATH.",
 'python':"Install Python from https://python.org and make sure it's on your PATH.",
}

def _required_tools(lang):
    _,_,compile_cmd,run_cmd=LANGS[lang]
    tools=[]
    if compile_cmd and compile_cmd[0] not in tools: tools.append(compile_cmd[0])
    if run_cmd and run_cmd[0] not in tools: tools.append(run_cmd[0])
    return tools

TOOL_ENV_OVERRIDE = {
    'gcc': 'GCC_PATH', 'g++': 'GPP_PATH', 'javac': 'JAVAC_PATH', 'java': 'JAVA_PATH', 'node': 'NODE_PATH',
}

def find_tool(tool, explain=False):
    """
    Locates an executable, trying (in order):
      1. An explicit override in backend/.env (GCC_PATH, GPP_PATH, JAVAC_PATH,
         JAVA_PATH, NODE_PATH) -- the most reliable option if auto-detection
         doesn't work for some reason, since it bypasses PATH entirely.
      2. shutil.which(tool) against the Flask process's *own* environment.
         Note: on Windows/macOS/Linux alike, a running process's environment
         is a snapshot taken when it started -- editing your system PATH
         afterwards does NOT update an already-running python app.py. This
         is standard OS behavior, not a bug in this app; restart the backend
         after installing/updating a compiler.
      3. A search of common install locations (Windows only).

    With explain=True, returns (path_or_None, trace) where trace lists what
    was tried, for surfacing in /api/languages so this isn't a black box.
    """
    trace = []
    override_var = TOOL_ENV_OVERRIDE.get(tool)
    if override_var:
        override = os.getenv(override_var)
        if override:
            ok = Path(override).exists()
            trace.append(f"{override_var}={override} ({'found' if ok else 'set but file does not exist'})")
            if ok:
                return (override, trace) if explain else override

    found = shutil.which(tool)
    trace.append(f"shutil.which('{tool}') -> {found or 'not found'}")
    if found:
        return (found, trace) if explain else found

    if os.name == 'nt':
        roots = []
        for r in [os.getenv('MSYS2_PATH'), 'C:/msys64', 'C:/mingw64', 'C:/TDM-GCC-64', 'C:/w64devkit',
                  'C:/ProgramData/mingw64', 'C:/ProgramData/chocolatey/lib/mingw/tools/install/mingw64',
                  str(Path.home() / 'scoop/apps/gcc/current'), str(Path.home() / 'scoop/apps/mingw/current'),
                  'C:/Program Files/Java', 'C:/Program Files/Eclipse Adoptium', 'C:/Program Files/nodejs']:
            if r and r not in roots: roots.append(r)
        names = {
            'gcc': ['ucrt64/bin/gcc.exe', 'mingw64/bin/gcc.exe', 'bin/gcc.exe'],
            'g++': ['ucrt64/bin/g++.exe', 'mingw64/bin/g++.exe', 'bin/g++.exe'],
            'javac': ['bin/javac.exe'], 'java': ['bin/java.exe'], 'node': ['node.exe'],
        }
        trace.append(f"searching known install roots: {roots}")
        for root in roots:
            for rel in names.get(tool, []):
                q = Path(root) / rel
                if q.exists():
                    trace.append(f"found at {q}")
                    return (str(q), trace) if explain else str(q)
        if tool in ('gcc', 'g++'):
            base = Path('C:/msys64')
            if base.exists():
                for q in base.glob('*/bin/' + tool + '.exe'):
                    if q.exists(): return (str(q), trace) if explain else str(q)
        if tool in ('java', 'javac'):
            for base in [Path('C:/Program Files/Java'), Path('C:/Program Files/Eclipse Adoptium')]:
                if base.exists():
                    for q in base.glob('*/bin/' + tool + '.exe'):
                        if q.exists(): return (str(q), trace) if explain else str(q)
    trace.append("not found anywhere searched")
    return (None, trace) if explain else None

def missing_tools(lang):
    return [t for t in _required_tools(lang) if not find_tool(t)]

def me(): return User.query.get(int(get_jwt_identity()))
def err(msg,code=400): return jsonify({'error':msg}),code

def gen_join_code():
    """A short, human-typeable, unique class code (Google-Classroom style, e.g. 7F3KQD)."""
    alphabet=string.ascii_uppercase+string.digits
    while True:
        code=''.join(random.choices(alphabet,k=6))
        if not Classroom.query.filter_by(join_code=code).first():
            return code

def class_obj(c, u=None):
    student_count=ClassEnrollment.query.filter_by(class_id=c.id).count()
    assignment_count=Assignment.query.filter_by(class_id=c.id,active=True).count()
    teacher=User.query.get(c.teacher_id)
    return {
        'id':c.id,'name':c.name,'section':c.section,
        'join_code':c.join_code,'teacher_id':c.teacher_id,
        'teacher_name':teacher.name if teacher else None,
        'student_count':student_count,'assignment_count':assignment_count,
        'created_at':c.created_at.isoformat(),
        'is_owner':bool(u and u.role=='teacher' and c.teacher_id==u.id),
    }

def _measure_run(cmd, cwd, input_text, timeout, env):
    """
    Runs `cmd`, returning (stdout, stderr, returncode, timed_out, elapsed_ms, memory_kb).

    elapsed_ms is real wall-clock time around the run step (never faked).
    memory_kb is the real peak resident-set size, sampled by polling the
    child process every 20ms in a background thread -- but only if `psutil`
    is installed; otherwise it's None (never guessed or hardcoded), and the
    UI shows "not available" rather than a made-up number.
    """
    start = time.perf_counter()
    proc = subprocess.Popen(cmd, cwd=cwd, text=True, stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
    peak = [0]
    stop = threading.Event()

    def poll_memory():
        try:
            ps_proc = psutil.Process(proc.pid)
            while not stop.is_set():
                try:
                    rss = ps_proc.memory_info().rss
                    if rss > peak[0]: peak[0] = rss
                except Exception:
                    break
                time.sleep(0.02)
        except Exception:
            pass

    watcher = None
    if psutil:
        watcher = threading.Thread(target=poll_memory, daemon=True)
        watcher.start()

    timed_out = False
    try:
        stdout, stderr = proc.communicate(input=input_text, timeout=timeout)
        returncode = proc.returncode
    except subprocess.TimeoutExpired:
        proc.kill()
        try:
            stdout, stderr = proc.communicate(timeout=2)
        except Exception:
            stdout, stderr = '', ''
        returncode = -1
        timed_out = True
    finally:
        stop.set()
        if watcher: watcher.join(timeout=0.5)

    elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
    memory_kb = round(peak[0] / 1024, 1) if (psutil and peak[0]) else None
    return stdout, stderr, returncode, timed_out, elapsed_ms, memory_kb

def run_code(lang,code,inp):
    if lang not in LANGS:return {'status':'unsupported','stdout':'','stderr':'Unsupported language','passed':False,'time_ms':None,'memory_kb':None}
    miss=missing_tools(lang)
    if miss:
        hint=TOOL_INSTALL_HINTS.get(lang,'')
        return {'status':'tool_not_found','stdout':'',
                'stderr':f"This server is missing a required tool for {LANGS[lang][0]}: {', '.join(miss)}. {hint}",
                'passed':False,'time_ms':None,'memory_kb':None}
    label,ext,compile_cmd,run_cmd=LANGS[lang]
    with tempfile.TemporaryDirectory(prefix='aie_') as td:
        d=Path(td); src=d/('Main'+ext); src.write_text(code,encoding='utf-8'); exe=d/('program.exe' if os.name=='nt' else 'program')
        def fmt(cmd):
            out=[x.format(src=str(src),exe=str(exe),dir=str(d)) for x in cmd]
            if out and find_tool(out[0]): out[0]=find_tool(out[0])
            return out
        try:
            # MSYS2/MinGW executables need their DLL directory on PATH at runtime.
            # If gcc/g++ was discovered by absolute path, inherit that directory so
            # the generated Windows executable can find libgcc/libstdc++ DLLs.
            proc_env = os.environ.copy()
            for tool_name in _required_tools(lang):
                tool_path = find_tool(tool_name)
                if tool_path:
                    proc_env['PATH'] = str(Path(tool_path).parent) + os.pathsep + proc_env.get('PATH','')
            if compile_cmd:
                c=subprocess.run(fmt(compile_cmd),cwd=d,text=True,input='',capture_output=True,timeout=8)
                if c.returncode!=0:
                    diagnostic=(c.stderr or c.stdout or 'Compiler exited with a non-zero status.').strip()
                    return {'status':'compile_error','stdout':c.stdout[-10000:],'stderr':diagnostic[-10000:],'passed':False,'time_ms':None,'memory_kb':None}
            stdout,stderr,rc,timed_out,elapsed_ms,memory_kb=_measure_run(fmt(run_cmd),d,inp,5,proc_env)
            if timed_out:
                return {'status':'timeout','stdout':stdout[-10000:],'stderr':(stderr or 'Execution timed out after 5 seconds.').strip()[-10000:],'passed':False,'time_ms':elapsed_ms,'memory_kb':memory_kb}
            return {'status':'passed' if rc==0 else 'runtime_error','stdout':stdout[-10000:],'stderr':stderr[-10000:],'passed':rc==0,'time_ms':elapsed_ms,'memory_kb':memory_kb}
        except FileNotFoundError as e:return {'status':'tool_not_found','stdout':'','stderr':str(e),'passed':False,'time_ms':None,'memory_kb':None}
        except subprocess.TimeoutExpired:return {'status':'timeout','stdout':'','stderr':'Execution timed out.','passed':False,'time_ms':None,'memory_kb':None}
        except Exception as e:return {'status':'execution_error','stdout':'','stderr':str(e),'passed':False,'time_ms':None,'memory_kb':None}

def normalize(x): return re.sub(r'\s+',' ',(x or '').strip())

def sanitize_test_results(results, reveal):
    """Hidden test cases should behave like a real online judge: the student
    sees pass/fail, status, and performance metrics (time/memory) per case,
    but never the actual hidden input, expected output, or their own
    program's raw output for a *correct-vs-wrong-answer* comparison (which
    would let them reverse-engineer the hidden suite). Teachers see
    everything since they authored the tests.

    Runtime errors, compile errors, and internal/setup errors are a
    different matter: that's diagnostic information about the student's OWN
    code failing to run at all, not about the hidden test data, and hiding
    it (as an earlier version of this function did) left students staring
    at a bare "Runtime Error" label with zero way to debug it. That error
    text is now always included for those statuses -- but a wrong_answer
    (the program ran fine, just produced the wrong output) still reveals
    nothing, since that WOULD leak the hidden expected output indirectly."""
    if reveal:
        return results
    ERROR_VISIBLE_STATUSES = {'runtime_error', 'compile_error', 'execution_error', 'tool_not_found'}
    out = []
    for r in results:
        item = {'status': r['status'], 'passed': r['passed'], 'time_ms': r.get('time_ms'), 'memory_kb': r.get('memory_kb')}
        if r['status'] in ERROR_VISIBLE_STATUSES:
            error_text = (r.get('stderr') or r.get('stdout') or '').strip()
            if error_text:
                item['error'] = error_text[:2000]
        out.append(item)
    return out

def _aggregate_perf(results):
    """Real measured performance across all test cases -- never estimated.
    Reports the worst-case (max) time and memory across cases, similar to
    how most online judges report a single Runtime/Memory figure."""
    times = [r['time_ms'] for r in results if r.get('time_ms') is not None]
    mems = [r['memory_kb'] for r in results if r.get('memory_kb') is not None]
    return (max(times) if times else None), (max(mems) if mems else None)

def _code_substance_ratio(code):
    """
    Rough estimate of how much real logic a submission actually contains,
    versus being empty/unmodified boilerplate. This directly fixes a bug
    where a submission that was literally just the unmodified starter
    template (e.g. `def main(): pass`) scored highly on Code Quality (1.7/2),
    Readability (1/1), Efficiency (2/2), and Programming Practices (0.9/1) --
    every one of those heuristics only measured superficial properties (code
    length, line length, presence of a '#', how fast it ran) with no check
    for whether the code does anything at all. A near-empty submission now
    has all of those scores scaled down sharply, not just Correctness.
    """
    boilerplate_patterns = [
        r'^if __name__', r'^public class Main', r'^int main\s*\(', r'^def main\s*\(\s*\)\s*:$',
        r'^function main\s*\(', r'^using namespace std;$', r'^import\s', r'^#include',
        r'^public static void main', r'^class Solution', r'^\}?\s*$',
    ]
    meaningful_chars = 0
    for line in code.splitlines():
        s = line.strip()
        if not s or s.startswith(('#', '//')):
            continue
        if s in ('pass', ';', '{', '}', 'return 0;', 'return;'):
            continue
        if any(re.match(p, s) for p in boilerplate_patterns):
            continue
        meaningful_chars += len(s)
    if meaningful_chars < 15: return 0.05   # essentially nothing written
    if meaningful_chars < 40: return 0.35   # a token attempt at best
    return 1.0

def _failure_summary(results):
    """e.g. '2 wrong answer, 1 runtime error' -- used to make the Correctness
    reason specific instead of just a bare pass count."""
    from collections import Counter
    fails = [r['status'] for r in results if not r['passed']]
    if not fails: return None
    counts = Counter(fails)
    return ", ".join(f"{v} {k.replace('_',' ')}" for k, v in counts.items())

def _estimate_complexity(code):
    """
    Extremely rough heuristic complexity guess from loop-nesting depth --
    NOT real static analysis, and it can't see complexity hidden inside
    built-ins (e.g. Python's slicing/`in`/sorted() are often O(n) or
    O(n log n) internally but involve no visible loop keyword at all).
    This is only ever used when no OpenAI key is configured; with a key,
    the LLM reads the actual algorithm and gives a real assessment instead.
    """
    max_depth = 0
    open_loop_indents = []
    for line in code.splitlines():
        stripped = line.strip()
        if not stripped: continue
        indent = len(line) - len(line.lstrip())
        open_loop_indents = [i for i in open_loop_indents if i < indent]
        if re.match(r'^(for|while)\b', stripped) or re.search(r'\bfor\s*\(', stripped):
            depth = len(open_loop_indents) + 1
            open_loop_indents.append(indent)
            max_depth = max(max_depth, depth)
    if max_depth == 0:
        return ("No explicit loop was detected structurally, which often means O(1) or O(n) -- but built-in "
                "operations (slicing, sorting, string reversal, etc.) can hide real loops this simple check can't see.")
    if max_depth == 1:
        return "A single (non-nested) loop over the input was detected, consistent with roughly O(n) time."
    return f"{max_depth} levels of nested loops were detected, consistent with roughly O(n^{max_depth}) time."

def evaluate(a,results,code):
    n=max(1,len(results)); passed=sum(1 for x in results if x['passed']); correctness=passed/n
    lines=[x for x in code.splitlines() if x.strip()]; comments=('#' in code or '//' in code or '/*' in code)
    num_lines=len(lines); long_lines=sum(len(x)>110 for x in lines)
    comment_count=sum(1 for x in lines if x.strip().startswith(('#','//')))
    readability=max(.5,1-min(.5,long_lines/max(1,num_lines)))
    quality=.85 if len(code)<6000 else .65; practices=.9 if comments else .7

    # Efficiency was previously a hardcoded 0.85 for every submission,
    # regardless of the code -- meaningless as a score. It's now derived from
    # the REAL measured wall-clock runtime of the test cases (the same
    # numbers shown to the student), not a guess. This is still a rough proxy
    # (input sizes are fixed per test case, so it can't derive true Big-O
    # complexity the way a human or LLM reading the algorithm could) -- but
    # it reflects the actual program, not a constant.
    runtime_ms, memory_kb = _aggregate_perf(results)
    if runtime_ms is None:
        efficiency = .75  # no successful run to measure (e.g. all cases errored)
    elif runtime_ms < 100: efficiency = 1.0
    elif runtime_ms < 500: efficiency = .85
    elif runtime_ms < 1500: efficiency = .6
    else: efficiency = .4

    substance = _code_substance_ratio(code)
    quality*=substance; readability*=substance; practices*=substance; efficiency*=substance

    vals={'correctness':correctness,'code quality':quality,'readability':readability,'efficiency':efficiency,'programming practices':practices,'best practices':practices}
    fail_text=_failure_summary(results)
    items=[]; total=maxm=0
    rub=Rubric.query.filter_by(assignment_id=a.id).all()
    for r in rub:
        ratio=next((v for k,v in vals.items() if k in r.name.lower()),.75 if substance>=1 else .75*substance)
        mark=round(r.marks*max(0,min(1,ratio)),2); total+=mark; maxm+=r.marks
        name_l=r.name.lower()

        # Each criterion gets its OWN reason derived from real facts about
        # THIS code -- previously every non-efficiency criterion shared the
        # exact same generic sentence, which was a real, reported bug.
        if substance < 0.5:
            reason=("Your submission looks like it's mostly unchanged starter template / contains almost no "
                    "actual logic, so this score reflects that rather than being independently high.")
        elif 'correct' in name_l:
            reason=f"{passed}/{n} automated test case(s) passed" + (f" ({fail_text})." if fail_text else ".")
        elif 'effic' in name_l:
            reason = (f"Based on measured runtime of {runtime_ms}ms (worst case across test cases)."
                      if runtime_ms is not None else
                      "No successful run was available to measure; this is a default estimate, not a real measurement.")
            reason += f" Estimated complexity: {_estimate_complexity(code)}"
            reason += (" This is a heuristic proxy, not a true Big-O analysis from reading your algorithm -- set up"
                       " an OpenAI API key for the LLM to give a real complexity assessment.")
        elif 'qual' in name_l or 'structure' in name_l or 'design' in name_l or 'logic' in name_l:
            reason=f"Your solution is {len(code)} characters across {num_lines} line(s) of code."
            reason += " Consider splitting the logic into smaller functions." if len(code)>4000 else " Length looks reasonable for this problem."
        elif 'read' in name_l:
            reason=(f"{long_lines} of {num_lines} line(s) exceed 110 characters, which can hurt readability."
                    if long_lines else f"All {num_lines} line(s) are a reasonable length, which helps readability.")
        elif 'practice' in name_l or 'convention' in name_l or 'style' in name_l:
            reason=(f"Found {comment_count} comment line(s) in your submission."
                    if comment_count else "No comments were found -- consider adding brief ones for non-obvious logic.")
        else:
            reason=f"Evaluated from {passed}/{n} automated tests and general code characteristics ({len(code)} characters, {num_lines} lines)."
        items.append({'rubric':r.name,'max_marks':r.marks,'marks':mark,'reason':reason})
    feedback=[]
    feedback.append(f"You passed {passed} out of {n} automated test cases." if passed<n else 'Excellent: all automated test cases passed.')

    # This is the fix for a real reported case: a submission whose logic was
    # entirely correct (proper palindrome check) failed every test because it
    # printed a full sentence instead of the exact expected "YES"/"NO". The
    # old generic feedback ("keep it modular...") gave no hint toward the
    # actual, very common problem. If the program ran cleanly (no crashes/
    # timeouts) on every failing case yet still got them all wrong, an exact
    # output-format mismatch is by far the most likely explanation.
    wrong_answer_count = sum(1 for r in results if r['status'] == 'wrong_answer')
    if substance >= 1 and passed == 0 and n > 0 and wrong_answer_count == n:
        feedback.append(
            "Every test case ran without crashing but still didn't match -- this usually means your program's "
            "LOGIC may be correct but its OUTPUT FORMAT doesn't exactly match what the question asks for. Check "
            "for things like: printing a full sentence instead of just the required word (e.g. 'YES'/'NO'), "
            "extra punctuation or quotes, wrong letter case, or extra whitespace. Compare your print statement's "
            "exact output, character for character, against the assignment's expected format."
        )
    else:
        feedback.append('Keep the solution modular and use meaningful variable/function names.')

    if runtime_ms is not None:
        feedback.append(f"Measured runtime was {runtime_ms}ms" + (f" and peak memory {memory_kb}KB" if memory_kb else "") + " (worst case across test cases).")
    feedback.append('Add short comments only where the logic needs clarification.' if not comments else 'Your comments are useful; keep them concise and focused.')
    return {'score':round(total,2),'max_score':maxm,'rubric_items':items,'feedback':' '.join(feedback),'source':'baseline','runtime_ms':runtime_ms,'memory_kb':memory_kb}


def llm_evaluate(a,results,code,lang,base):
    """AI evaluator using OpenRouter's OpenAI-compatible API.

    The compiler/test runner remains authoritative for execution evidence.
    OpenRouter is used only to interpret the assignment, rubric, submitted
    code, and real test results and produce individualized rubric feedback.
    No heuristic score is returned as an AI result.
    """
    key=os.getenv('OPENROUTER_API_KEY','').strip()
    if not key:
        raise RuntimeError('OPENROUTER_API_KEY is not configured. Add your OpenRouter API key to backend/.env.')

    model=os.getenv('OPENROUTER_MODEL','openrouter/free').strip() or 'openrouter/free'
    rubrics=Rubric.query.filter_by(assignment_id=a.id).all()
    rub='\n'.join(f"- {r.name}: {r.description} ({r.marks} marks)" for r in rubrics)
    tests='\n'.join(
        f"Test {i+1}: input={r['input']!r}, expected_output={r['expected']!r}, "
        f"actual_output={r['stdout']!r}, status={r['status']}, passed={r['passed']}, "
        f"runtime_ms={r.get('time_ms')}, memory_kb={r.get('memory_kb')}"
        for i,r in enumerate(results)
    )
    passed=sum(1 for r in results if r['passed'])
    total_tests=len(results)
    wrong_answers=sum(1 for r in results if r['status']=='wrong_answer')
    compile_errors=sum(1 for r in results if r['status']=='compile_error')
    runtime_errors=sum(1 for r in results if r['status']=='runtime_error')
    timeouts=sum(1 for r in results if r['status']=='timeout')

    prompt=f"""
You are the AI evaluator inside a university programming-assignment evaluation platform.
Read ONE student's actual {lang} code, the assignment, the teacher's rubric, and the REAL execution evidence.

Your job is to evaluate THIS exact submission, not to produce generic feedback.

Rules:
1. Automated test results are authoritative. Never invent or contradict pass/fail, expected output, actual output, runtime, memory, compiler diagnostics, or timeout information.
2. A wrong_answer means the program ran but its output did not match the required output. Distinguish algorithmic correctness from exact judge-output correctness.
3. If the algorithm appears logically correct but prints extra text, explain the exact output-format problem using the real expected and actual output. Example: expected "YES" but actual "YES, the string is a palindrome" means the extra text causes the judge failure.
4. If a compile error exists, explain the actual compiler diagnostic and point to the likely code construct responsible. Do not call it an algorithm error unless the evidence supports that.
5. If a runtime error exists, explain the observed runtime error and connect it to the student's actual code.
6. If a timeout exists, discuss the actual algorithm and likely complexity issue. Do not invent a performance problem when tests passed quickly.
7. If tests pass, identify concrete strengths in THIS code and still mention meaningful improvements where appropriate.
8. Inspect the actual code: variable/function names, control flow, loops, conditions, data structures, input/output, comments, edge cases, duplicated logic, and language-specific practices.
9. For Efficiency, derive realistic Big-O time and space complexity by reading the algorithm. Runtime/memory measurements are supporting evidence, not a substitute for code analysis.
10. Every rubric reason must be unique, criterion-specific, and tied to observable details in THIS submission. Never reuse one generic sentence for multiple criteria.
11. Overall feedback must sound like a knowledgeable programming mentor who actually read THIS submission. Mention the most important observed success/failure first, then concrete fixes.
12. Feedback must vary when the submitted code or test evidence changes.
13. Never mention OpenRouter, the API, this prompt, JSON, or internal implementation details in student-facing feedback.
14. Score only against the teacher's rubric. Do not invent additional marks or criteria.
15. If the submission is empty or essentially starter boilerplate, score it appropriately low and explain exactly what is missing.

EXECUTION COUNTS
Passed: {passed}/{total_tests}
Wrong answer: {wrong_answers}
Compile errors: {compile_errors}
Runtime errors: {runtime_errors}
Timeouts: {timeouts}

Return ONLY valid JSON with this exact shape:
{{
  "score": number,
  "max_score": number,
  "rubric_items": [
    {{"rubric": "exact rubric name", "max_marks": number, "marks": number, "reason": "criterion-specific reason"}}
  ],
  "feedback": "individualized overall feedback"
}}

ASSIGNMENT
Title: {a.title}
Description:
{a.description}

RUBRIC
{rub}

DETAILED TEST RESULTS
{tests}

STUDENT SUBMISSION
```{lang}
{code}
```
"""

    payload={
        'model':model,
        'messages':[
            {'role':'system','content':'You are a precise university programming assignment evaluator. Return only valid JSON.'},
            {'role':'user','content':prompt}
        ],
        'temperature':0.25,
        'max_tokens':3000,
    }
    headers={
        'Authorization':f'Bearer {key}',
        'Content-Type':'application/json',
        'HTTP-Referer':os.getenv('OPENROUTER_SITE_URL','http://localhost:5173'),
        'X-Title':os.getenv('OPENROUTER_APP_NAME','AI Assignment Evaluator'),
    }

    errors=[]
    for attempt in range(2):
        try:
            response=requests.post(
                'https://openrouter.ai/api/v1/chat/completions',
                headers=headers,
                json=payload,
                timeout=60
            )
            if response.status_code >= 400:
                try:
                    detail=response.json()
                except Exception:
                    detail=response.text[:1000]
                raise RuntimeError(f'OpenRouter HTTP {response.status_code}: {detail}')

            data=response.json()
            choices=data.get('choices') or []
            if not choices:
                raise ValueError('OpenRouter returned no choices.')
            message=choices[0].get('message') or {}
            raw=message.get('content','')
            if isinstance(raw,list):
                raw=''.join(str(x.get('text','')) if isinstance(x,dict) else str(x) for x in raw)
            raw=str(raw or '').strip()
            if raw.startswith('```'):
                raw=re.sub(r'^```(?:json)?\s*|\s*```$','',raw,flags=re.I).strip()
            if not raw:
                raise ValueError('OpenRouter returned an empty evaluation.')
            data=json.loads(raw)

            returned={str(x.get('rubric','')).strip():x for x in data.get('rubric_items',[])}
            items=[]; total=0.0; maxm=0.0
            for r in rubrics:
                maxm += float(r.marks)
                item=returned.get(r.name)
                if not item:
                    raise ValueError(f'OpenRouter omitted rubric criterion: {r.name}')
                marks=max(0.0,min(float(r.marks),float(item.get('marks',0))))
                reason=str(item.get('reason','')).strip()
                if not reason:
                    raise ValueError(f'OpenRouter returned an empty reason for: {r.name}')
                items.append({'rubric':r.name,'max_marks':float(r.marks),'marks':round(marks,2),'reason':reason})
                total += marks

            feedback=str(data.get('feedback','')).strip()
            if not feedback:
                raise ValueError('OpenRouter returned empty overall feedback.')

            result={
                'score':round(total,2), 'max_score':round(maxm,2), 'rubric_items':items,
                'feedback':feedback, 'source':'llm', 'llm_provider':'OpenRouter',
                'llm_model':model, 'runtime_ms':base.get('runtime_ms'), 'memory_kb':base.get('memory_kb')
            }
            print(f'[llm_evaluate] Graded via OpenRouter ({model}) -- score {result["score"]}/{result["max_score"]}.')
            return result
        except Exception as e:
            errors.append(str(e))
            msg=str(e).lower()
            retryable=('429' in msg or 'rate limit' in msg or '503' in msg or '502' in msg or
                       '504' in msg or 'timeout' in msg or 'temporarily unavailable' in msg)
            if retryable and attempt == 0:
                print(f'[llm_evaluate] OpenRouter temporary failure; retrying in 1s: {e}')
                time.sleep(1)
                continue
            break

    details=' | '.join(errors[-2:])
    print(f'[llm_evaluate] AI evaluation failed through OpenRouter: {details}')
    raise RuntimeError(
        'AI evaluation is temporarily unavailable. The submission was not scored as an AI result. '
        'Please retry in a moment. OpenRouter error: ' + details
    )


def assignment_obj(a, student=None, teacher=None):
    tests=TestCase.query.filter_by(assignment_id=a.id).all(); rub=Rubric.query.filter_by(assignment_id=a.id).all()
    latest=None; finished=False
    if student:
        latest=Submission.query.filter_by(assignment_id=a.id,student_id=student.id,assignment_version=a.attempt_version).order_by(Submission.created_at.desc(),Submission.id.desc()).first()
        finished=Finish.query.filter_by(assignment_id=a.id,student_id=student.id,assignment_version=a.attempt_version).first() is not None
    due=a.due_date.isoformat() if a.due_date else None
    cls=Classroom.query.get(a.class_id) if a.class_id else None
    # "locked" now means the student explicitly clicked Finish Test for the
    # current attempt -- not merely having submitted at least once. Students
    # can Submit as many times as they like to iterate on failing test cases;
    # only Finish Test ends the attempt and only THEN can they no longer
    # re-enter. Leaving the page any other way (nav bar, browser back) never
    # locks anything.
    out={'id':a.id,'title':a.title,'description':a.description,'test_case_count':len(tests),'due_date':due,'attempt_version':a.attempt_version,'submitted':bool(latest),'has_submission':bool(latest),'locked':finished,'finished':finished,'submission_id':latest.id if latest else None,'can_attempt':(not finished) and (not a.due_date or utc_now_naive() <= a.due_date),'rubrics':[{'id':r.id,'name':r.name,'description':r.description,'max_marks':r.marks} for r in rub],
        'class_id':a.class_id,'class_name':cls.name if cls else None}
    if teacher:
        # Powers the "who submitted / who hasn't" view on the teacher side --
        # counted against everyone currently enrolled in the assignment's
        # class, not just students who happened to submit.
        total_students=ClassEnrollment.query.filter_by(class_id=a.class_id).count() if a.class_id else 0
        rows=_latest_only(Submission.query.filter_by(assignment_id=a.id,assignment_version=a.attempt_version).all())
        submitted_count=len(rows)
        out['total_students']=total_students
        out['submitted_count']=submitted_count
        out['not_submitted_count']=max(total_students-submitted_count,0)
    return out

with app.app_context():
    db.create_all()
    # Lightweight migration for databases created by earlier project versions.
    insp=inspect(db.engine)
    cols={c['name'] for c in insp.get_columns('assignment')}
    if 'due_date' not in cols: db.session.execute(text('ALTER TABLE assignment ADD COLUMN due_date DATETIME'))
    if 'attempt_version' not in cols: db.session.execute(text('ALTER TABLE assignment ADD COLUMN attempt_version INTEGER NOT NULL DEFAULT 1'))
    if 'class_id' not in cols: db.session.execute(text('ALTER TABLE assignment ADD COLUMN class_id INTEGER'))
    cols2={c['name'] for c in insp.get_columns('submission')}
    if 'flag_reason' not in cols2: db.session.execute(text('ALTER TABLE submission ADD COLUMN flag_reason TEXT'))
    if 'assignment_version' not in cols2: db.session.execute(text('ALTER TABLE submission ADD COLUMN assignment_version INTEGER NOT NULL DEFAULT 1'))
    cols3={c['name'] for c in insp.get_columns('user')}
    if 'reset_token_hash' not in cols3: db.session.execute(text('ALTER TABLE user ADD COLUMN reset_token_hash VARCHAR(64)'))
    if 'reset_token_expires' not in cols3: db.session.execute(text('ALTER TABLE user ADD COLUMN reset_token_expires DATETIME'))
    if 'otp_hash' not in cols3: db.session.execute(text('ALTER TABLE user ADD COLUMN otp_hash VARCHAR(64)'))
    if 'otp_expires' not in cols3: db.session.execute(text('ALTER TABLE user ADD COLUMN otp_expires DATETIME'))
    # Students can now Submit multiple times per attempt (to iterate on
    # failing test cases) -- only explicitly clicking "Finish Test" ends an
    # attempt (see the Finish model). The old one-submission-per-attempt
    # unique index would now incorrectly block that, so it's dropped here.
    try:
        db.session.execute(text('DROP INDEX IF EXISTS ux_submission_one_per_attempt'))
    except Exception:
        db.session.rollback()
    db.session.commit()

@app.get('/api/health')
def health():
    return jsonify({
        'status':'ok',
        'service':'AI Assignment Evaluator',
        'ai_provider':'OpenRouter',
        'ai_configured':bool(os.getenv('OPENROUTER_API_KEY','').strip()),
        'ai_model':os.getenv('OPENROUTER_MODEL','openrouter/free')
    })
@app.get('/api/languages')
def languages():
    out=[]
    for k,v in LANGS.items():
        needed=_required_tools(k)
        detected={t:find_tool(t) for t in needed}
        miss=[t for t,p in detected.items() if not p]
        entry={
            'id':k,'name':v[0],'extension':v[1],
            'available':not miss,
            'missing_tools':miss,
            'hint':TOOL_INSTALL_HINTS.get(k) if miss else None,
            'detected_paths':detected,
        }
        if miss:
            # Full trace of what was tried for each missing tool -- makes
            # "why isn't this detected" answerable from the browser instead
            # of guesswork, and is what the in-app "Recheck" button surfaces.
            entry['trace']={t:find_tool(t,explain=True)[1] for t in miss}
        out.append(entry)
    return jsonify(out)

@app.post('/api/auth/register')
def register():
    d=request.json or {}; email=(d.get('email') or '').lower().strip()
    if not d.get('name') or not email or not d.get('password'):return err('All fields are required')
    role=d.get('role','student')
    if role not in ('student','teacher'):return err('Invalid role')
    if User.query.filter_by(email=email).first():return err('Email already registered',409)
    u=User(name=d['name'].strip(),email=email,password=generate_password_hash(d['password']),role=role);db.session.add(u);db.session.commit()
    return jsonify({'message':'Registration successful'}),201
@app.post('/api/auth/login')
def login():
    d=request.json or {};u=User.query.filter_by(email=(d.get('email') or '').lower().strip()).first()
    if not u or not check_password_hash(u.password,d.get('password','')):return err('Invalid email or password',401)
    t=create_access_token(identity=str(u.id));return jsonify({'token':t,'user':{'id':u.id,'name':u.name,'email':u.email,'role':u.role}})

@app.post('/api/auth/forgot-password')
def forgot_password():
    d=request.json or {}; email=(d.get('email') or '').lower().strip()
    if not email:return err('Enter your email address')
    u=User.query.filter_by(email=email).first()

    # Never reveal whether an account exists. When SMTP is configured, the
    # endpoint always returns the same response and only sends the OTP for a
    # real account. SMTP failures are surfaced as a server error so the UI
    # never claims that an email was sent when it was not.
    if not SMTP_CONFIGURED:
        return err('Password-reset email is not configured. Add SMTP_USER and SMTP_PASSWORD to backend/.env, then restart the server.',503)

    if u:
        code=f"{secrets.randbelow(1000000):06d}"
        u.otp_hash=hashlib.sha256(code.encode()).hexdigest()
        u.otp_expires=utc_now_naive()+timedelta(minutes=10)
        u.reset_token_hash=None; u.reset_token_expires=None
        db.session.commit()
        try:
            send_reset_code_email(u.email,code)
        except Exception as exc:
            # Do not leave a valid OTP behind if delivery failed.
            u.otp_hash=None; u.otp_expires=None
            db.session.commit()
            app.logger.exception('Password reset email failed: %s',exc)
            return err('We could not send the reset email right now. Check the SMTP settings in backend/.env and try again.',503)

    return jsonify({
        'message':'If an account exists for that email, a 6-digit reset code has been sent to it.',
        'can_verify':True
    })

@app.post('/api/auth/verify-reset-code')
def verify_reset_code():
    d=request.json or {}; email=(d.get('email') or '').lower().strip(); code=(d.get('code') or '').strip()
    if not email or not code:return err('Enter the email and the code you were sent')
    u=User.query.filter_by(email=email).first()
    if not u or not u.otp_hash or not u.otp_expires or utc_now_naive() > u.otp_expires or hashlib.sha256(code.encode()).hexdigest() != u.otp_hash:
        return err('That code is incorrect or has expired. Please request a new one.',400)
    # The code is single-use: clear it immediately, and issue a short-lived
    # reset ticket so the final "set new password" step doesn't need the
    # code re-entered (and can't replay this same code again either).
    u.otp_hash=None; u.otp_expires=None
    raw_token=secrets.token_urlsafe(32)
    u.reset_token_hash=hashlib.sha256(raw_token.encode()).hexdigest()
    u.reset_token_expires=utc_now_naive()+timedelta(minutes=15)
    db.session.commit()
    return jsonify({'message':'Code verified — choose your new password.','reset_token':raw_token})

@app.post('/api/auth/reset-password')
def reset_password():
    d=request.json or {}; token=(d.get('token') or '').strip(); password=d.get('password') or ''
    if not token or not password:return err('Please verify your reset code again')
    if len(password) < 6:return err('Password must be at least 6 characters')
    token_hash=hashlib.sha256(token.encode()).hexdigest()
    u=User.query.filter_by(reset_token_hash=token_hash).first()
    if not u or not u.reset_token_expires or utc_now_naive() > u.reset_token_expires:
        return err('Your session for this reset has expired. Please request a new code.',400)
    u.password=generate_password_hash(password)
    u.reset_token_hash=None; u.reset_token_expires=None
    db.session.commit()
    return jsonify({'message':'Password reset — you can now sign in with your new password.'})

@app.get('/api/auth/me')
@jwt_required()
def auth_me():
    # Lets the frontend silently validate a token restored from localStorage
    # (e.g. after a page reload) instead of forcing the user to log in again.
    u=me()
    if not u: return err('User not found',404)
    return jsonify({'user':{'id':u.id,'name':u.name,'email':u.email,'role':u.role}})

@app.post('/api/classes')
@jwt_required()
def create_class():
    u=me()
    if u.role!='teacher':return err('Teacher access required',403)
    d=request.json or {}; name=(d.get('name') or '').strip()
    if not name:return err('Class name is required')
    c=Classroom(name=name,section=(d.get('section') or '').strip(),teacher_id=u.id,join_code=gen_join_code())
    db.session.add(c); db.session.commit()
    return jsonify(class_obj(c,u)),201

@app.get('/api/classes')
@jwt_required()
def list_classes():
    u=me()
    if u.role=='teacher':
        rows=Classroom.query.filter_by(teacher_id=u.id).order_by(Classroom.id.desc()).all()
    else:
        rows=(Classroom.query.join(ClassEnrollment,ClassEnrollment.class_id==Classroom.id)
              .filter(ClassEnrollment.student_id==u.id).order_by(Classroom.id.desc()).all())
    return jsonify([class_obj(c,u) for c in rows])

@app.get('/api/classes/<int:cid>')
@jwt_required()
def class_detail(cid):
    c=Classroom.query.get_or_404(cid); u=me()
    if u.role=='teacher' and c.teacher_id!=u.id:return err('Forbidden',403)
    if u.role=='student' and not ClassEnrollment.query.filter_by(class_id=c.id,student_id=u.id).first():
        return err('Forbidden',403)
    data=class_obj(c,u)
    if u.role=='teacher':
        # The "People" roster -- lets a teacher see exactly who is in the
        # class (and how many), same as Google Classroom's People tab.
        data['students']=[{'id':s.id,'name':s.name,'email':s.email} for s in
            User.query.join(ClassEnrollment,ClassEnrollment.student_id==User.id)
            .filter(ClassEnrollment.class_id==c.id).order_by(User.name).all()]
    return jsonify(data)

@app.post('/api/classes/join')
@jwt_required()
def join_class():
    u=me()
    if u.role!='student':return err('Student access required',403)
    d=request.json or {}; code=(d.get('code') or '').strip().upper()
    if not code:return err('Class code is required')
    c=Classroom.query.filter_by(join_code=code).first()
    if not c:return err('No class found with that code. Double-check it with your teacher.',404)
    # A student only ever belongs to the classes they were explicitly given
    # the code for -- there is no browsing/joining of other teachers' or
    # other sections' classes.
    if ClassEnrollment.query.filter_by(class_id=c.id,student_id=u.id).first():
        return err('You already joined this class',409)
    db.session.add(ClassEnrollment(class_id=c.id,student_id=u.id)); db.session.commit()
    return jsonify(class_obj(c,u)),201

@app.get('/api/assignments')
@jwt_required()
def assignments():
    u=me()
    q=Assignment.query.filter_by(active=True)
    class_id=request.args.get('class_id',type=int)
    # Same class of bug as submissions: a teacher's management view should
    # only show assignments *they* created, not every teacher's. A student
    # only ever sees assignments posted to a class they've actually joined --
    # never every active assignment in the system.
    if u.role=='teacher':
        q=q.filter_by(teacher_id=u.id)
        if class_id:q=q.filter_by(class_id=class_id)
    else:
        enrolled=[e.class_id for e in ClassEnrollment.query.filter_by(student_id=u.id).all()]
        q=q.filter(Assignment.class_id.in_(enrolled))
        if class_id:q=q.filter_by(class_id=class_id)
    rows=q.order_by(Assignment.id.desc()).all()
    return jsonify([assignment_obj(a, student=u if u.role=='student' else None, teacher=u if u.role=='teacher' else None) for a in rows])
@app.get('/api/assignments/<int:aid>')
@jwt_required()
def assignment_single(aid):
    # Lets the coding workspace load a single assignment directly from the URL,
    # so opening (or reloading) /assignments/<id> works without depending on
    # in-memory navigation state from the assignments list page.
    a=Assignment.query.get_or_404(aid); u=me()
    if u.role=='student' and not (a.class_id and ClassEnrollment.query.filter_by(class_id=a.class_id,student_id=u.id).first()):
        return err('Forbidden',403)
    if u.role=='teacher' and a.teacher_id!=u.id:return err('Forbidden',403)
    return jsonify(assignment_obj(a, student=u if u.role=='student' else None, teacher=u if u.role=='teacher' else None))

@app.get('/api/assignments/<int:aid>/roster')
@jwt_required()
def assignment_roster(aid):
    """
    The teacher-facing "who submitted / who hasn't" list -- every student
    enrolled in the assignment's class, each marked submitted or not, with
    their score if graded. This is what makes it easy to spot who still
    needs to be chased up, instead of only seeing the submissions that exist.
    """
    a=Assignment.query.get_or_404(aid); u=me()
    if u.role!='teacher' or a.teacher_id!=u.id:return err('Forbidden',403)
    students=(User.query.join(ClassEnrollment,ClassEnrollment.student_id==User.id)
              .filter(ClassEnrollment.class_id==a.class_id).order_by(User.name).all()) if a.class_id else []
    rows=_latest_only(Submission.query.filter_by(assignment_id=a.id,assignment_version=a.attempt_version).all())
    by_student={s.student_id:s for s in rows}
    finished_ids={f.student_id for f in Finish.query.filter_by(assignment_id=a.id,assignment_version=a.attempt_version).all()}
    out=[]
    for s in students:
        sub=by_student.get(s.id)
        out.append({
            'student_id':s.id,'name':s.name,'email':s.email,
            'submitted':bool(sub),'finished':s.id in finished_ids,
            'submission_id':sub.id if sub else None,
            'score':(sub.final_score if sub and sub.final_score is not None else (sub.ai_score if sub else None)),
            'status':sub.status if sub else 'not_submitted',
            'flag_reason':sub.flag_reason if sub else None,
        })
    submitted_count=sum(1 for x in out if x['submitted'])
    cls=Classroom.query.get(a.class_id) if a.class_id else None
    return jsonify({
        'assignment':{'id':a.id,'title':a.title,'class_id':a.class_id,'class_name':cls.name if cls else None},
        'total_students':len(students),'submitted_count':submitted_count,'not_submitted_count':len(students)-submitted_count,
        'students':out,
    })

@app.post('/api/assignments')
@jwt_required()
def create_assignment():
    u=me()
    if u.role!='teacher':return err('Teacher access required',403)
    d=request.json or {}
    if not d.get('title') or not d.get('description'):return err('Title and description are required')
    cls=Classroom.query.get(d.get('class_id'))
    if not cls or cls.teacher_id!=u.id:return err('Select one of your classes to post this assignment to')
    due=None
    if d.get('due_date'):
        try: due=datetime.fromisoformat(str(d['due_date']).replace('Z','+00:00')).replace(tzinfo=None)
        except ValueError: return err('Invalid due date')
        if due <= utc_now_naive(): return err('Due date must be in the future')
    a=Assignment(title=d['title'].strip(),description=d['description'].strip(),teacher_id=u.id,class_id=cls.id,due_date=due);db.session.add(a);db.session.flush()
    test_cases=d.get('test_cases',[])
    if not test_cases: return err('Add at least one hidden test case')
    for t in test_cases:
        if t.get('expected') is not None and str(t.get('expected','')).strip()!='':
            db.session.add(TestCase(assignment_id=a.id,input_data=str(t.get('input','')),expected=str(t.get('expected',''))))
    default=[('Correctness','Functional correctness based on automated tests.',4),('Code Quality','Structure and maintainability.',2),('Readability','Naming, formatting and understandable logic.',1),('Efficiency','Reasonable time and space complexity.',2),('Programming Practices','Good programming practices and useful comments.',1)]
    supplied=d.get('rubrics') or []
    rubrics=[]
    for r in supplied:
        name=str(r.get('name','')).strip(); description=str(r.get('description','')).strip(); marks=float(r.get('marks',0) or 0)
        if name and marks>0: rubrics.append((name,description or 'Evaluation criterion.',marks))
    if not rubrics: rubrics=default
    total=round(sum(x[2] for x in rubrics),2)
    if abs(total-10.0)>0.001:
        db.session.rollback(); return err(f'Rubric total must be exactly 10 marks. Current total: {total}',400)
    for n,desc,m in rubrics: db.session.add(Rubric(assignment_id=a.id,name=n,description=desc,marks=m))
    db.session.commit();return jsonify({'id':a.id,'message':'Assignment created','rubric_total':total}),201

@app.put('/api/assignments/<int:aid>/extend')
@jwt_required()
def extend_assignment(aid):
    u=me(); a=Assignment.query.get_or_404(aid)
    if u.role!='teacher' or a.teacher_id!=u.id: return err('Teacher access required',403)
    d=request.json or {}; raw=d.get('due_date')
    if not raw: return err('New due date is required')
    try: due=datetime.fromisoformat(str(raw).replace('Z','+00:00')).replace(tzinfo=None)
    except ValueError: return err('Invalid due date')
    if due <= utc_now_naive(): return err('New due date must be in the future')
    a.due_date=due; a.attempt_version += 1; db.session.commit()
    return jsonify({'message':'Due date extended. Students can attempt again.','due_date':a.due_date.isoformat(),'attempt_version':a.attempt_version})

@app.post('/api/execute')
@jwt_required()
def execute_preview():
    u=me()
    if u.role!='student':return err('Student access required',403)
    d=request.json or {};lang=d.get('language');code=d.get('code','');inp=d.get('input','')
    if lang not in LANGS:return err('Choose a supported language')
    if not code.strip():return err('Code is required')
    return jsonify(run_code(lang,code,inp))

@app.post('/api/submissions')
@jwt_required()
def submit():
    u=me()
    if u.role!='student':return err('Student access required',403)
    d=request.json or {};a=Assignment.query.get_or_404(d.get('assignment_id'));lang=d.get('language');code=d.get('code','')
    if lang not in LANGS:return err('Choose a supported language')
    if not code.strip():return err('Code is required')
    # Students can Submit as many times as they want to iterate on failing
    # test cases -- only clicking "Finish Test" ends the attempt. The only
    # things that actually block a submission now are: the attempt already
    # being finished, or the due date having passed.
    if Finish.query.filter_by(assignment_id=a.id,student_id=u.id,assignment_version=a.attempt_version).first():
        return err('You already finished this assignment. The teacher must extend the due date to allow another attempt.',409)
    if a.due_date and utc_now_naive() > a.due_date: return err('The due date has passed. Ask your teacher to extend the due date.',403)
    results=[]
    for t in TestCase.query.filter_by(assignment_id=a.id).all():
        x=run_code(lang,code,t.input_data); passed=x['status']=='passed' and normalize(x['stdout'])==normalize(t.expected)
        # x['status']=='passed' only means the program *ran* without error --
        # it says nothing about whether the output was correct. Previously a
        # wrong-answer case (ran fine, wrong output) was mislabeled 'passed'
        # even though passed=False, which was misleading in review views.
        if passed: status='passed'
        elif x['status']=='passed': status='wrong_answer'
        else: status=x['status']
        results.append({'input':t.input_data,'expected':t.expected,'stdout':x['stdout'],'stderr':x['stderr'],'status':status,'passed':passed,'time_ms':x.get('time_ms'),'memory_kb':x.get('memory_kb')})
    base=evaluate(a,results,code)
    try:
        ev=llm_evaluate(a,results,code,lang,base)
    except RuntimeError as e:
        # Never silently convert an AI failure into a heuristic score. The
        # project is explicitly configured for AI-based evaluation.
        return err(str(e),503)
    # `flag_reason` is only ever sent by the coding workspace's own
    # auto-submit-on-3rd-tab-switch path -- never by a normal manual Submit
    # click. When present, fold it into the AI's own feedback text (so the
    # evaluation record itself documents the possible malpractice, not just a
    # side column) and keep it on the row for the roster/review views.
    flag_reason=(d.get('flag_reason') or '').strip() or None
    feedback=ev.get('feedback','')
    if flag_reason:
        feedback=(feedback + f"\n\n⚠ Academic integrity flag: {flag_reason}").strip()
        ev=dict(ev); ev['feedback']=feedback; ev['malpractice']=flag_reason
    s=Submission(assignment_id=a.id,student_id=u.id,language=lang,code=code,assignment_version=a.attempt_version,ai_score=float(ev.get('score',0)),feedback=feedback,evaluation=json.dumps({**ev,'test_results':results}),status='evaluated',flag_reason=flag_reason)
    db.session.add(s); db.session.commit()
    return jsonify({'id':s.id,'status':s.status,'score':s.ai_score,'evaluation':ev,'test_results':sanitize_test_results(results,False)}),201

@app.post('/api/assignments/<int:aid>/finish')
@jwt_required()
def finish_attempt(aid):
    """
    The real, explicit end of a student's attempt -- separate from Submit.
    Requires at least one submission to exist for the current attempt
    (nothing to grade otherwise). Once this succeeds, the student can no
    longer re-enter this assignment (until/unless the teacher extends the
    due date, which starts a fresh attempt_version). The most recent
    Submission at this moment becomes what the teacher reviews.
    """
    a=Assignment.query.get_or_404(aid); u=me()
    if u.role!='student':return err('Student access required',403)
    if Finish.query.filter_by(assignment_id=a.id,student_id=u.id,assignment_version=a.attempt_version).first():
        return err('This attempt was already finished.',409)
    latest=Submission.query.filter_by(assignment_id=a.id,student_id=u.id,assignment_version=a.attempt_version).order_by(Submission.created_at.desc(),Submission.id.desc()).first()
    if not latest:
        return err('Submit at least once before finishing.',400)
    db.session.add(Finish(assignment_id=a.id,student_id=u.id,assignment_version=a.attempt_version))
    db.session.commit()
    return jsonify({'finished':True,'submission_id':latest.id})

def _latest_only(rows):
    """Given Submission rows (any order), keep only the most recent one per
    (assignment_id, student_id, assignment_version) -- a student may have
    submitted several times while iterating before finishing; only the
    last one before Finish Test is what actually counts."""
    best={}
    for s in rows:
        key=(s.assignment_id,s.student_id,s.assignment_version)
        cur=best.get(key)
        if cur is None or (s.created_at,s.id) > (cur.created_at,cur.id):
            best[key]=s
    return list(best.values())

@app.get('/api/submissions/mine')
@jwt_required()
def mine():
    u=me();
    if u.role!='student':return err('Student access required',403)
    rows=Submission.query.filter_by(student_id=u.id).order_by(Submission.created_at.desc()).all()
    rows=sorted(_latest_only(rows), key=lambda s:s.created_at, reverse=True)
    return jsonify([{'id':s.id,'assignment':Assignment.query.get(s.assignment_id).title,'language':s.language,'score':s.final_score if s.final_score is not None else s.ai_score,'ai_score':s.ai_score,'status':s.status,'feedback':s.feedback,'flag_reason':s.flag_reason,'created_at':s.created_at.isoformat()} for s in rows])
@app.get('/api/submissions')
@jwt_required()
def all_submissions():
    u=me()
    if u.role!='teacher':return err('Teacher access required',403)
    # BUG FIX: this previously queried every submission in the database with
    # no filter at all, so any teacher account could see every other
    # teacher's students, assignments, and scores. Submissions are now
    # joined through Assignment and restricted to assignments this teacher
    # actually created.
    rows=(Submission.query.join(Assignment, Submission.assignment_id==Assignment.id)
          .filter(Assignment.teacher_id==u.id)
          .order_by(Submission.created_at.desc()).all())
    # A student may have submitted several times while iterating before
    # clicking Finish Test -- the teacher should only ever see the most
    # recent one per (assignment, student, attempt), not every intermediate
    # attempt.
    rows=sorted(_latest_only(rows), key=lambda s:s.created_at, reverse=True)
    def _class_name(aid):
        a=Assignment.query.get(aid); c=Classroom.query.get(a.class_id) if a and a.class_id else None
        return c.name if c else None
    return jsonify([{'id':s.id,'assignment':Assignment.query.get(s.assignment_id).title,'class_name':_class_name(s.assignment_id),'student':User.query.get(s.student_id).name,'language':s.language,'score':s.final_score if s.final_score is not None else s.ai_score,'ai_score':s.ai_score,'status':s.status,'flag_reason':s.flag_reason,'created_at':s.created_at.isoformat()} for s in rows])
@app.get('/api/submissions/<int:sid>')
@jwt_required()
def submission_detail(sid):
    s=Submission.query.get_or_404(sid);u=me()
    if u.role=='student' and s.student_id!=u.id:return err('Forbidden',403)
    if u.role=='teacher' and Assignment.query.get(s.assignment_id).teacher_id!=u.id:return err('Forbidden',403)
    ev=json.loads(s.evaluation or '{}')
    # Teachers (who authored the hidden test cases) see full detail for
    # grading/debugging; students only ever see pass/fail + status, so the
    # hidden suite can't be reverse-engineered from their own results page.
    if 'test_results' in ev and u.role!='teacher':
        ev['test_results']=sanitize_test_results(ev['test_results'],False)
    return jsonify({'id':s.id,'assignment':Assignment.query.get(s.assignment_id).title,'student':User.query.get(s.student_id).name,'language':s.language,'code':s.code,'ai_score':s.ai_score,'final_score':s.final_score if s.final_score is not None else s.ai_score,'teacher_comment':s.teacher_comment,'feedback':s.feedback,'flag_reason':s.flag_reason,'evaluation':ev,'status':s.status,'created_at':s.created_at.isoformat()})
@app.put('/api/submissions/<int:sid>/review')
@jwt_required()
def review(sid):
    s=Submission.query.get_or_404(sid);u=me()
    if u.role!='teacher' or Assignment.query.get(s.assignment_id).teacher_id!=u.id:return err('Forbidden',403)
    d=request.json or {};score=float(d.get('score',0));maxm=sum(r.marks for r in Rubric.query.filter_by(assignment_id=s.assignment_id).all())
    if score<0 or score>maxm:return err(f'Score must be between 0 and {maxm}')
    s.final_score=score;s.teacher_comment=d.get('comment','');s.status='teacher_approved';db.session.commit();return jsonify({'message':'Final score approved','score':score})

if __name__=='__main__':
    print('LLM Assignment Evaluator API is running!')
    app.run(debug=True,host='127.0.0.1',port=5000)
