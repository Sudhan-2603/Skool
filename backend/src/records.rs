use super::*;
use auth::User;

pub fn collection(raw: &str) -> Result<&'static str> {
    Ok(match raw.to_ascii_lowercase().as_str() {
        "staff" | "staffs" => "staffs",
        "attendance" | "attendances" => "attendances",
        "leave" | "leaverequests" | "leaves" => "leaves",
        "library" | "librarybooks" => "librarybooks",
        "online-classes" | "onlineclass" | "onlineclasses" => "onlineclasses",
        "examresult" | "examresults" | "result" | "results" => "examresults",
        "timetable" | "timetables" => "timetables",
        "payroll" | "payrolls" => "payrolls",
        "transport" | "transports" => "transports",
        "transport-route" | "transport-routes" | "transportroute" | "transportroutes" => {
            "transportroutes"
        }
        "hostel" | "hostels" => "hostels",
        "fee" | "fees" => "fees",
        "class" | "classes" => "classes",
        "subject" | "subjects" => "subjects",
        "assignment" | "assignments" => "assignments",
        "student" | "students" => "students",
        "notice" | "notices" => "notices",
        "user" | "users" => "users",
        "inventories" | "inventory" => "inventories",
        "feedback" | "feedbacks" => "feedbacks",
        _ => return Err(MISSING),
    })
}
fn singular(c: &str) -> &str {
    match c {
        "classes" => "class",
        "onlineclasses" => "onlineClass",
        "librarybooks" => "book",
        "examresults" => "result",
        "inventories" => "inventory",
        "timetables" => "slot",
        "transportroutes" => "transportRoute",
        _ => c.strip_suffix('s').unwrap_or(c),
    }
}
fn route(path: &str) -> Result<(&str, Option<&str>, Option<&str>)> {
    let mut parts = path.trim_end_matches('/').split('/');
    let mut name = parts.next().ok_or(MISSING)?;
    if name == "finance" {
        name = parts.next().ok_or(MISSING)?;
        if !matches!(name, "fees" | "payroll") {
            return Err(MISSING);
        }
    }
    let key = parts.next();
    let action = parts.next();
    if parts.next().is_some() {
        return Err(MISSING);
    }
    Ok((name, key, action))
}
const LINKS: [(&str, &str); 8] = [
    ("student", "students"),
    ("user", "users"),
    ("class", "classes"),
    ("teacher", "staffs"),
    ("subject", "subjects"),
    ("staff", "staffs"),
    ("applicant", "users"),
    ("postedBy", "users"),
];

// Fetch each related collection once per batch, including nested student profiles.
pub async fn populate(app: &App, rows: &mut [Value]) -> Result<()> {
    for (field, table) in LINKS {
        let mut ids = std::collections::HashSet::new();
        for row in rows.iter() {
            if let Some(s) = row[field].as_str() {
                ids.insert(s.to_owned());
            }
            if field == "user" {
                if let Some(s) = row["student"]["user"].as_str() {
                    ids.insert(s.to_owned());
                }
            }
        }
        if ids.is_empty() {
            continue;
        }
        let keys: Vec<_> = ids
            .iter()
            .flat_map(|s| [id(s), Bson::String(s.clone())])
            .collect();
        let mut cursor = app
            .table(table)
            .find(doc! {"_id":{"$in":keys}})
            .projection(doc! {"password":0})
            .await?;
        let mut map = HashMap::new();
        while let Some(d) = cursor.try_next().await? {
            let v = view(d);
            map.insert(string(&v, "_id").to_owned(), v);
        }
        for row in rows.iter_mut() {
            if let Some(v) = map.get(string(row, field)) {
                row[field] = v.clone();
                if matches!(field, "teacher" | "subject") && row[format!("{field}Name")].is_null() {
                    row[format!("{field}Name")] = v["name"].clone();
                }
            }
            if field == "user" {
                if let Some(v) = map.get(string(&row["student"], "user")) {
                    row["student"]["user"] = v.clone();
                }
            }
        }
    }
    Ok(())
}

pub fn student_filter(s: &str) -> Document {
    doc! {"$or":[{"student":{"$in":[s,id(s)]}},{"studentId":s},{"admissionNo":s},{"_id":id(s)}]}
}
pub async fn scope(app: &App, user: &User, c: &str) -> Result<Document> {
    if user.role == "admin" {
        return Ok(doc! {});
    }
    if c == "users" {
        return Err(DENIED);
    }
    if matches!(c, "payrolls" | "feedbacks") {
        user.allow(&["staff"])?;
    }
    if matches!(user.role.as_str(), "teacher" | "staff") {
        return Ok(doc! {});
    }
    match c {
        "students" | "fees" | "examresults" | "attendances" => {
            let s = user.student(app).await?;
            let key = s.get("_id").ok_or(DENIED)?.clone();
            if c == "students" {
                return Ok(doc! {"_id":key});
            }
            let hex = public(key.clone());
            let mut options = vec![
                doc! {"student":key},
                doc! {"student":hex.as_str().unwrap_or("")},
                doc! {"studentId":hex.as_str().unwrap_or("")},
            ];
            if let Ok(a) = s.get_str("admissionNo") {
                if !a.is_empty() {
                    options.push(doc! {"admissionNo":a})
                }
            }
            Ok(doc! {"$or":options})
        }
        "leaves" => Ok(doc! {"applicant":user.uid.clone()}),
        "inventories" => Err(DENIED),
        _ => Ok(doc! {}),
    }
}
fn matches_query(row: &Value, p: &Params, c: &str) -> bool {
    for (k, val) in p {
        if val.is_empty() {
            continue;
        }
        let s = val.to_lowercase();
        let has = |a: &str| string(row, a).to_lowercase().contains(&s);
        let ok = match k.as_str() {
            "search" => {
                [
                    "title",
                    "author",
                    "name",
                    "admissionNo",
                    "employeeId",
                    "email",
                ]
                .iter()
                .any(|a| has(a))
                    || string(&row["user"], "name").to_lowercase().contains(&s)
            }
            "className" => string(row, k).eq_ignore_ascii_case(val),
            "hostelName" => has(k),
            "date" => string(row, "date").starts_with(val),
            "startDate" => string(row, "date") >= val.as_str(),
            "endDate" => string(row, "date")
                .get(..val.len())
                .is_some_and(|d| d <= val.as_str()),
            "available" if c == "librarybooks" => {
                s != "true" || number(&row["availableCopies"]) > 0.
            }
            "available" => row["isAvailable"] == (s == "true"),
            "audience" => {
                row[k] == *val
                    || row[k] == "all"
                    || row[k]
                        .as_array()
                        .is_some_and(|a| a.iter().any(|v| v == val || v == "all"))
            }
            "role" if c == "staffs" => {
                let title = string(row, "designation").to_lowercase();
                let teacher = row["role"] == "teacher"
                    || row["user"]["role"] == "teacher"
                    || ["teacher", "lecturer", "professor"]
                        .iter()
                        .any(|t| title.contains(t));
                match s.as_str() {
                    "teacher" => {
                        teacher
                            || ["math", "science", "english"]
                                .iter()
                                .any(|a| string(row, "department").to_lowercase().contains(a))
                    }
                    "staff" => !teacher,
                    _ => true,
                }
            }
            "role" => true,
            "studentId" | "student" => [
                &row["student"],
                &row["student"]["_id"],
                &row["studentId"],
                &row["_id"],
                &row["admissionNo"],
                &row["studentName"],
                &row["name"],
            ]
            .iter()
            .any(|x| x.as_str().is_some_and(|v| v.eq_ignore_ascii_case(val))),
            _ => {
                let key = if k == "classId" { "class" } else { k.as_str() };
                row[key].as_str() == Some(val)
                    || row[key]["_id"].as_str() == Some(val)
                    || row[key].to_string() == *val
            }
        };
        if !ok {
            return false;
        }
    }
    true
}
pub async fn read(
    State(app): State<App>,
    Path(path): Path<String>,
    Query(p): Query<Params>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    let (raw, key, action) = route(&path)?;
    if action.is_some() {
        return Err(MISSING);
    }
    let c = collection(raw)?;
    let u = auth::current(&app, &h).await?;
    let mut filter = scope(&app, &u, c).await?;
    if let Some(k) = key {
        filter = doc! {"$and":[filter,by_id(k)]};
    }
    let mut rows = stats::load(&app, c, filter).await?;
    if !matches!(u.role.as_str(), "admin" | "teacher" | "staff") {
        let owner = if c == "assignments" {
            u.student(&app).await.ok().map(view)
        } else {
            None
        };
        for row in &mut rows {
            for k in [
                "salary",
                "borrowedBy",
                "occupants",
                "parentPhone",
                "address",
                "phone",
                "user",
            ] {
                if c != "students" {
                    row.as_object_mut().unwrap().remove(k);
                }
            }
            if let Some(a) = row["submissions"].as_array_mut() {
                a.retain(|s| owner.as_ref().is_some_and(|o| o["_id"] == s["student"]));
            }
        }
    }
    populate(&app, &mut rows).await?;
    if !matches!(u.role.as_str(), "admin" | "teacher" | "staff") {
        for row in &mut rows {
            for field in ["teacher", "staff", "postedBy"] {
                if let Some(profile) = row.get_mut(field).and_then(Value::as_object_mut) {
                    profile.retain(|k, _| matches!(k.as_str(), "_id" | "name" | "role" | "department" | "designation"));
                }
            }
        }
    }
    if key.is_some() {
        let mut v = rows.pop().ok_or(MISSING)?;
        if v[singular(c)].is_null() {
            v[singular(c)] = v.clone();
        }
        return Ok(Json(v));
    }
    rows.retain(|row| matches_query(row, &p, c));
    let mut out =
        json!({"success":true,"count":rows.len(),"items":rows,"data":rows,(raw):rows,(c):rows});
    match c {
        "librarybooks" => out["books"] = json!(rows),
        "transportroutes" => out["transportRoutes"] = json!(rows),
        "onlineclasses" => out["classes"] = json!(rows),
        _ => {}
    }
    Ok(Json(out))
}

fn permissions(u: &User, c: &str, m: &Method) -> Result<()> {
    let roles: &[&str] = match c {
        "leaves" | "feedbacks" if m == Method::POST => return Ok(()),
        "students" | "notices" | "examresults" | "assignments" if m == Method::DELETE => &[],
        "notices" if m == Method::POST => &["teacher", "staff"],
        "students" | "notices" | "fees" | "librarybooks" | "payrolls" | "hostels"
        | "transports" | "leaves" | "inventories" => &["staff"],
        "attendances" => &["staff", "teacher"],
        "timetables" | "examresults" | "assignments" | "onlineclasses" => &["teacher"],
        _ => &[],
    };
    u.allow(roles)
}
fn meeting(v: &mut Value) {
    use rand::Rng;
    let chunk = |n| {
        (0..n)
            .map(|_| rand::thread_rng().gen_range(b'a'..=b'z') as char)
            .collect::<String>()
    };
    let code = format!("{}-{}-{}", chunk(3), chunk(4), chunk(3));
    v["platform"] = json!("Google Meet");
    if v["meetingLink"].is_null() && v["meetingUrl"].is_null() {
        v["meetingLink"] = json!(format!("https://meet.google.com/{code}"));
        v["meetingCode"] = json!(code);
    }
    for (a, b) in [
        ("topic", "title"),
        ("scheduledDate", "date"),
        ("time", "startTime"),
        ("meetingLink", "meetingUrl"),
    ] {
        if v[a].is_null() {
            v[a] = v[b].clone();
        }
        if v[b].is_null() {
            v[b] = v[a].clone();
        }
    }
    if v["duration"].is_null() {
        v["duration"] = json!("60 mins")
    }
    if v["status"].is_null() {
        v["status"] = json!("Scheduled")
    }
}
pub fn prepare(c: &str, mut v: Value, uid: Bson, create: bool) -> Result<Document> {
    let obj = v.as_object_mut().ok_or(BAD)?;
    for k in [
        "_id",
        "password",
        "createdAt",
        "updatedAt",
        "firebaseUid",
        "passwordHash",
    ] {
        obj.remove(k);
    }
    if create {
        let status = match c {
            "fees" | "payrolls" | "leaves" => "pending",
            "assignments" => "active",
            _ => "",
        };
        if !status.is_empty() {
            obj.entry("status").or_insert(json!(status));
        }
        if c == "librarybooks" {
            let copies = obj.entry("totalCopies").or_insert(json!(1)).clone();
            obj.entry("availableCopies").or_insert(copies);
        }
        if c == "onlineclasses" {
            meeting(&mut v)
        }
    }
    match c {
        "examresults" if number(&v["maxMarks"]) > 0. => {
            let pct = 100. * number(&v["marksObtained"]) / number(&v["maxMarks"]);
            v["grade"] = json!([
                (90., "A+"),
                (80., "A"),
                (70., "B+"),
                (60., "B"),
                (50., "C"),
                (40., "D")
            ]
            .into_iter()
            .find(|(n, _)| pct >= *n)
            .map_or("F", |x| x.1));
        }
        "fees" if !v["amount"].is_null() => {
            v["totalAmount"] = json!(number(&v["amount"]) - number(&v["discount"]))
        }
        "payrolls" if !v["basicSalary"].is_null() => {
            v["netPay"] = json!(
                number(&v["basicSalary"]) + number(&v["allowances"]) - number(&v["deductions"])
            )
        }
        "leaves" if !v["fromDate"].is_null() && !v["toDate"].is_null() => {
            let date = |k| {
                chrono::NaiveDate::parse_from_str(string(&v, k).get(..10).unwrap_or(""), "%Y-%m-%d")
                    .map_err(|_| BAD)
            };
            let days = (date("toDate")? - date("fromDate")?).num_days() + 1;
            if days < 1 {
                return Err(BAD);
            }
            v["totalDays"] = json!(days);
        }
        _ => {}
    }
    let mut d = document(&v)?;
    for (field, _) in LINKS {
        let alt = format!("{field}Id");
        let key = v[field]
            .as_str()
            .or(v[field]["_id"].as_str())
            .or(v[&alt].as_str());
        if let Some(key) = key {
            d.insert(field, id(key));
        }
    }
    if create {
        d.insert("createdAt", DateTime::now());
        let actor = match c {
            "fees" => "createdBy",
            "examresults" => "enteredBy",
            "notices" => "postedBy",
            "leaves" => "applicant",
            "payrolls" => "processedBy",
            _ => "",
        };
        if !actor.is_empty() {
            d.insert(actor, uid);
        }
    }
    d.insert("updatedAt", DateTime::now());
    Ok(d)
}
async fn insert(app: &App, c: &str, v: Value, u: &User) -> Result<Document> {
    if c == "users" {
        let role = match string(&v, "role") {
            "" => "student",
            r => r,
        };
        return auth::create_user(app, &v, role).await;
    }
    let mut d = prepare(c, v.clone(), u.uid.clone(), true)?;
    let key = ObjectId::new();
    d.insert("_id", key);
    let mut linked = None;
    if matches!(c, "students" | "staffs") {
        let (field, prefix) = if c == "students" {
            ("admissionNo", "STU")
        } else {
            ("employeeId", "EMP")
        };
        if !d.contains_key(field) {
            d.insert(field, format!("{prefix}-{}", &key.to_hex()[16..]));
        }
        if !d.contains_key("isActive") {
            d.insert("isActive", true);
        }
        if !string(&v, "password").is_empty() {
            let role = if c == "students" {
                "student"
            } else if v["role"] == "teacher" {
                "teacher"
            } else {
                "staff"
            };
            let user = auth::create_user(app, &v, role).await?;
            let user_id = user.get_object_id("_id").map_err(|_| INTERNAL)?;
            d.insert("user", user_id);
            linked = Some(user_id);
        }
    }
    if c == "fees" && !d.contains_key("invoiceNo") {
        d.insert(
            "invoiceNo",
            format!("INV-{}-{}", Utc::now().year(), &key.to_hex()[16..]),
        );
    }
    if let Err(e) = app.table(c).insert_one(&d).await {
        if let Some(user_id) = linked {
            app.table("users").delete_one(doc! {"_id":user_id}).await?;
        }
        return Err(e.into());
    }
    Ok(d)
}
pub async fn write(
    State(app): State<App>,
    Path(path): Path<String>,
    m: Method,
    h: HeaderMap,
    body: axum::body::Bytes,
) -> Result<(StatusCode, Json<Value>)> {
    let (raw, key, action) = route(&path)?;
    let c = collection(raw)?;
    let u = auth::current(&app, &h).await?;
    let mut v: Value = if body.is_empty() || m == Method::DELETE {
        json!({})
    } else {
        serde_json::from_slice(&body).map_err(|_| BAD)?
    };
    if !v.is_object() {
        return Err(BAD);
    }
    if let (Some(k), Some(a)) = (key, action) {
        return Ok((
            StatusCode::OK,
            Json(actions::change(&app, &u, c, k, a, m, v).await?),
        ));
    }
    permissions(&u, c, &m)?;
    let coll = app.table(c);
    let (d, status, msg) = match (m, key) {
        (Method::POST, None) => {
            if !matches!(u.role.as_str(), "admin" | "teacher" | "staff") {
                for (field, _) in LINKS {
                    let obj = v.as_object_mut().ok_or(BAD)?;
                    obj.remove(field);
                    obj.remove(&format!("{field}Id"));
                }
                if c == "feedbacks" {
                    v["studentId"] = u.profile["_id"].clone();
                    v["studentName"] = u.profile["name"].clone();
                }
            }
            if c == "leaves" {
                v["status"] = json!("pending");
                v.as_object_mut().unwrap().remove("approvedBy");
            }
            (
                insert(&app, c, v, &u).await?,
                StatusCode::CREATED,
                "Document created successfully",
            )
        }
        (Method::PUT | Method::PATCH, Some(k)) => {
            let old = coll.find_one(by_id(k)).await?.ok_or(MISSING)?;
            let before = view(old);
            let fields: &[&str] = match c {
                "fees" => &["amount", "discount"],
                "payrolls" => &["basicSalary", "allowances", "deductions"],
                "examresults" => &["maxMarks", "marksObtained"],
                "leaves" => &["fromDate", "toDate"],
                _ => &[],
            };
            if fields.iter().any(|k| !v[*k].is_null()) {
                for k in fields {
                    if v[*k].is_null() {
                        v[*k] = before[*k].clone();
                    }
                }
            }
            let changes = prepare(c, v, u.uid, false)?;
            let d = coll
                .find_one_and_update(by_id(k), doc! {"$set":changes})
                .return_document(ReturnDocument::After)
                .await?
                .ok_or(MISSING)?;
            (d, StatusCode::OK, "Document updated successfully")
        }
        (Method::DELETE, Some(k)) => {
            if coll.delete_one(by_id(k)).await?.deleted_count == 0 {
                return Err(MISSING);
            }
            return Ok((
                StatusCode::OK,
                Json(json!({"success":true,"message":"Document deleted successfully"})),
            ));
        }
        _ => return Err(MISSING),
    };
    let mut item = view(d);
    if matches!(u.role.as_str(), "admin" | "teacher" | "staff") {
        populate(&app, std::slice::from_mut(&mut item)).await?;
    }
    let mut out =
        json!({"success":true,"message":msg,"item":item,"data":item,(raw):item,(singular(c)):item});
    if status == StatusCode::CREATED {
        for (k, val) in item.as_object().unwrap() {
            if out[k].is_null() {
                out[k] = val.clone();
            }
        }
    }
    Ok((status, Json(out)))
}
