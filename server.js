const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");

const app = express();
const PORT = process.env.PORT || 3000;
const db = new Database(path.join(__dirname, "hr.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS employees (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 full_name TEXT NOT NULL, birth_date TEXT NOT NULL,
 passport TEXT NOT NULL UNIQUE, phone TEXT NOT NULL,
 email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL,
 department TEXT NOT NULL, position TEXT NOT NULL,
 salary REAL NOT NULL CHECK(salary >= 0), hire_date TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'Работает' CHECK(status IN ('Работает','Уволен')),
 dismissed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_employee_name ON employees(full_name);
CREATE TABLE IF NOT EXISTS departments(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS positions(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE COLLATE NOCASE);
`);

const seed = (table, values) => {
 const insert = db.prepare(`INSERT OR IGNORE INTO ${table}(name) VALUES (?)`);
 values.forEach(v => insert.run(v));
};
seed("departments", ["Администрация","Бухгалтерия","Отдел продаж","Разработка","Маркетинг","Кадры","Техническая поддержка"]);
seed("positions", ["Директор","Менеджер","Бухгалтер","Разработчик","Дизайнер","HR-специалист","Специалист поддержки"]);
for (const x of db.prepare("SELECT DISTINCT department AS name FROM employees").all()) seed("departments",[x.name]);
for (const x of db.prepare("SELECT DISTINCT position AS name FROM employees").all()) seed("positions",[x.name]);

app.use(express.json());
app.use(express.static(path.join(__dirname,"public")));

function validate(d) {
 const required = ["full_name","birth_date","passport","phone","address","department","position","hire_date"];
 for (const k of required) if (!String(d[k] ?? "").trim()) return "Заполните все обязательные поля";
 if (!/^\d{4} \d{6}$/.test(d.passport)) return "Паспорт: 0000 000000";
 if (!/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/.test(d.phone)) return "Телефон: +7 (999) 999-99-99";
 if (!Number.isFinite(Number(d.salary)) || Number(d.salary) < 0) return "Некорректная зарплата";
 if (new Date(d.birth_date) > new Date() || new Date(d.hire_date) > new Date()) return "Дата не может быть в будущем";
 return null;
}
app.get("/api/employees",(req,res)=>{
 const {search="",department="",position=""}=req.query;
 res.json(db.prepare(`SELECT * FROM employees WHERE full_name LIKE @search AND (@department='' OR department=@department) AND (@position='' OR position=@position) ORDER BY status,full_name COLLATE NOCASE`).all({search:`%${search}%`,department,position}));
});
app.get("/api/filters",(req,res)=>res.json({
 departments:db.prepare("SELECT name FROM departments ORDER BY name").all().map(x=>x.name),
 positions:db.prepare("SELECT name FROM positions ORDER BY name").all().map(x=>x.name)
}));
function addCatalog(table,value,res){
 const name=String(value||"").trim();
 if(!name||name.length>80)return res.status(400).json({error:"Название должно содержать от 1 до 80 символов"});
 try{db.prepare(`INSERT INTO ${table}(name) VALUES (?)`).run(name);res.status(201).json({name});}
 catch(e){res.status(409).json({error:"Такое значение уже существует"});}
}
app.post("/api/departments",(req,res)=>addCatalog("departments",req.body.name,res));
app.post("/api/positions",(req,res)=>addCatalog("positions",req.body.name,res));
app.post("/api/employees",(req,res)=>{
 const error=validate(req.body); if(error)return res.status(400).json({error});
 try{
  const result=db.prepare(`INSERT INTO employees(full_name,birth_date,passport,phone,email,address,department,position,salary,hire_date)
  VALUES(@full_name,@birth_date,@passport,@phone,@email,@address,@department,@position,@salary,@hire_date)`)
  .run({...req.body,email:req.body.email||"",salary:Number(req.body.salary)});
  res.status(201).json(db.prepare("SELECT * FROM employees WHERE id=?").get(result.lastInsertRowid));
 }catch(e){res.status(409).json({error:e.code==="SQLITE_CONSTRAINT_UNIQUE"?"Паспорт уже зарегистрирован":"Не удалось создать запись"});}
});
app.put("/api/employees/:id",(req,res)=>{
 const old=db.prepare("SELECT * FROM employees WHERE id=?").get(req.params.id);
 if(!old)return res.status(404).json({error:"Сотрудник не найден"});
 if(old.status==="Уволен")return res.status(403).json({error:"Уволенного сотрудника редактировать нельзя"});
 const error=validate(req.body);if(error)return res.status(400).json({error});
 try{
  db.prepare(`UPDATE employees SET full_name=@full_name,birth_date=@birth_date,passport=@passport,phone=@phone,email=@email,address=@address,department=@department,position=@position,salary=@salary,hire_date=@hire_date,updated_at=CURRENT_TIMESTAMP WHERE id=@id`)
  .run({...req.body,email:req.body.email||"",salary:Number(req.body.salary),id:Number(req.params.id)});
  res.json(db.prepare("SELECT * FROM employees WHERE id=?").get(req.params.id));
 }catch(e){res.status(409).json({error:"Паспорт уже зарегистрирован или данные некорректны"});}
});
app.post("/api/employees/:id/dismiss",(req,res)=>{
 const old=db.prepare("SELECT * FROM employees WHERE id=?").get(req.params.id);
 if(!old)return res.status(404).json({error:"Сотрудник не найден"});
 if(old.status==="Уволен")return res.status(409).json({error:"Сотрудник уже уволен"});
 db.prepare("UPDATE employees SET status='Уволен',dismissed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(req.params.id);
 res.json(db.prepare("SELECT * FROM employees WHERE id=?").get(req.params.id));
});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`HR app running at http://localhost:${PORT}`));
