from app import app,db,User,Assignment,TestCase,Rubric,Classroom,ClassEnrollment,gen_join_code
from werkzeug.security import generate_password_hash
from datetime import datetime, timedelta
with app.app_context():
    db.create_all()
    t=User.query.filter_by(email='teacher@example.com').first()
    if not t:
        t=User(name='Demo Teacher',email='teacher@example.com',password='x',role='teacher');t.password=generate_password_hash('Teacher@123');db.session.add(t)
    s=User.query.filter_by(email='student@example.com').first()
    if not s:
        s=User(name='Demo Student',email='student@example.com',password='x',role='student');s.password=generate_password_hash('Student@123');db.session.add(s)
    db.session.commit()

    c=Classroom.query.filter_by(teacher_id=t.id,name='Demo Class').first()
    if not c:
        c=Classroom(name='Demo Class',section='Section A',teacher_id=t.id,join_code=gen_join_code());db.session.add(c);db.session.commit()
    if not ClassEnrollment.query.filter_by(class_id=c.id,student_id=s.id).first():
        db.session.add(ClassEnrollment(class_id=c.id,student_id=s.id));db.session.commit()

    if not Assignment.query.first():
        a=Assignment(title='Palindrome Checker',description='Write a program that reads one string and prints YES if it is a palindrome and NO otherwise. The student chooses the programming language during submission.',teacher_id=t.id,class_id=c.id);db.session.add(a);db.session.flush()
        for i,o in [('madam','YES'),('hello','NO'),('level','YES'),('python','NO'),('racecar','YES')]:db.session.add(TestCase(assignment_id=a.id,input_data=i,expected=o))
        for n,d,m in [('Correctness','Functional correctness based on automated test cases.',4),('Code Quality','Structure and maintainability.',2),('Readability','Naming and formatting.',1),('Efficiency','Reasonable time and space complexity.',2),('Programming Practices','Good practices and useful comments.',1)]:db.session.add(Rubric(assignment_id=a.id,name=n,description=d,marks=m))
        db.session.commit()
    print(f'Demo ready: teacher@example.com / Teacher@123 | student@example.com / Student@123 | Demo Class join code: {c.join_code}')
