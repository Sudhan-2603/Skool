    Updating crates.io index
use super::*;
pub async fn load(app: &App, c: &str, filter: Document) -> Result<Vec<Value>> {
    let sort = match c {
        "notices" => doc! {"isPinned":-1,"createdAt":-1},
        "librarybooks" => doc! {"title":1},
        "attendances" => doc! {"date":-1},
        _ => doc! {"createdAt":-1},
    };
    let mut cur = app
        .table(c)
        .find(filter)
        .sort(sort)
        .projection(doc! {"password":0})
        .await?;
    let mut rows = vec![];
    while let Some(row) = cur.try_next().await? {
        rows.push(view(row));
    }
    Ok(rows)
}
fn pct(a: usize, b: usize) -> String {
    format!("{:.0}%", 100. * a as f64 / b.max(1) as f64)
}
fn percentage(a: f64, b: f64) -> Value {
    if b > 0. {
        json!(format!("{:.1}", 100. * a / b))
    } else {
        json!(0)
    }
}
fn fee(v: &Value) -> f64 {
    if v["totalAmount"].is_null() {
        number(&v["amount"])
    } else {
        number(&v["totalAmount"])
    }
}
pub async fn finance(State(app): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    auth::current(&app, &h).await?.allow(&["staff"])?;
    let fees = load(&app, "fees", doc! {}).await?;
    let sum = |s: &str| {
        fees.iter()
            .filter(|v| s.is_empty() || v["status"] == s)
            .map(fee)
            .sum::<f64>()
    };
    Ok(Json(
        json!({"success":true,"summary":{"total":sum(""),"collected":sum("paid"),"pending":sum("pending"),"overdue":sum("overdue")}}),
    ))
}
pub async fn attendance(
    State(app): State<App>,
    Query(p): Query<Params>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    let u = auth::current(&app, &h).await?;
    let scope = records::scope(&app, &u, "attendances").await?;
    let student = records::student_filter(p.get("studentId").ok_or(BAD)?);
    let month = p.get("month").ok_or(BAD)?.parse::<u32>().map_err(|_| BAD)?;
    let prefix = format!("{}-{month:02}-", p.get("year").ok_or(BAD)?);
    let mut rows = load(&app, "attendances", doc! {"$and":[scope,student]}).await?;
    rows.retain(|v| string(v, "date").starts_with(&prefix));
    let count = |s: &str| rows.iter().filter(|v| v["status"] == s).count();
    Ok(Json(
        json!({"success":true,"summary":{"total":rows.len(),"present":count("present"),"absent":count("absent"),"late":count("late"),"excused":count("excused"),"percentage":percentage(count("present") as f64,rows.len() as f64)}}),
    ))
}
pub async fn report(
    State(app): State<App>,
    Path((s, exam)): Path<(String, String)>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    let u = auth::current(&app, &h).await?;
    let scope = records::scope(&app, &u, "examresults").await?;
    let mut rows = load(
        &app,
        "examresults",
        doc! {"$and":[scope,records::student_filter(&s)],"examType":exam},
    )
    .await?;
    records::populate(&app, &mut rows).await?;
    let total = rows.iter().map(|v| number(&v["maxMarks"])).sum::<f64>();
    let earned = rows
        .iter()
        .map(|v| number(&v["marksObtained"]))
        .sum::<f64>();
    Ok(Json(
        json!({"success":true,"results":rows,"summary":{"totalMarks":total,"marksObtained":earned,"percentage":percentage(earned,total)}}),
    ))
}

pub async fn overview(
    State(app): State<App>,
    Query(p): Query<Params>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    auth::current(&app, &h)
        .await?
        .allow(&["teacher", "staff"])?;
    let (students, classes, fees, attendance, mut notices) = tokio::try_join!(
        load(&app, "students", doc! {}),
        load(&app, "classes", doc! {}),
        load(&app, "fees", doc! {}),
        load(&app, "attendances", doc! {}),
        load(&app, "notices", doc! {})
    )?;
    notices.truncate(5);
    let staff = app.table("staffs").count_documents(doc! {}).await? as usize;
    let n = students.len();
    let users = (app.table("users").count_documents(doc! {}).await? as usize)
        .max(n + staff)
        .max(1);
    let now = Utc::now().date_naive();
    let month = match p.get("period").map(String::as_str).unwrap_or("This Month") {
        "This Month" => Some(now),
        "Last Month" => now.checked_sub_months(chrono::Months::new(1)),
        _ => None,
    }
    .map(|d| d.format("%Y-%m").to_string());
    let mut revenue = 0.;
    let mut pending = 0.;
    let mut categories = std::collections::BTreeMap::new();
    for v in &fees {
        let paid = v["status"] == "paid";
        let date = v[if paid { "paidDate" } else { "dueDate" }]
            .as_str()
            .unwrap_or_else(|| string(v, "createdAt"));
        if month.as_ref().is_some_and(|m| !date.starts_with(m)) {
            continue;
        }
        if paid {
            revenue += fee(v);
            let label = v["feeType"]
                .as_str()
                .or(v["className"].as_str())
                .unwrap_or("General Tuition");
            *categories.entry(label).or_insert(0.) += fee(v);
        } else {
            pending += fee(v)
        }
    }
    let colors = [
        "#6366f1, #8b5cf6",
        "#06b6d4, #38bdf8",
        "#10b981, #34d399",
        "#f59e0b, #fb923c",
        "#ec4899, #a855f7",
    ];
    let names = ["Pro", "Business", "Enterprise", "Addons", "Special"];
    let dist:Vec<_>=categories.into_iter().enumerate().map(|(i,(label,value))|{
        json!({"label":label,"value":value,"percent":format!("{:.1}%",100.*value/if revenue==0.{1.}else{revenue}),
            "gradId":format!("gradDonut{}",names[i%5]),"cssGrad":format!("linear-gradient(135deg, {})",colors[i%5])})
    }).collect();
    let class_dist:Vec<_>=classes.iter().enumerate().map(|(i,c)|{
        let name=c["className"].as_str().unwrap_or_else(||string(c,"name"));
        let count=students.iter().filter(|s|s["class"]==c["_id"]||s["class"]["_id"]==c["_id"]||s["className"]==name).count();
        json!({"name":name,"count":format!("{count} Students"),"pct":(count as f64*100./6.).round().clamp(15.,100.),"gradient":format!("linear-gradient(90deg, {})",colors[i%5])})
    }).collect();
    let steps: Vec<_> = [
        ("1. Registered Accounts", users, "100%".to_owned()),
        ("2. Enrolled Students", n, pct(n, users)),
        ("3. Allocated Classes", classes.len(), "100%".to_owned()),
        ("4. Verified Faculty", staff, pct(staff, users)),
    ]
    .into_iter()
    .map(|(label, count, percent)| json!({"label":label,"count":count.to_string(),"pct":percent}))
    .collect();
    let rate = if attendance.is_empty() {
        "95.0%".to_owned()
    } else {
        pct(
            attendance
                .iter()
                .filter(|v| v["status"] == "present")
                .count(),
            attendance.len(),
        )
    };
    Ok(Json(
        json!({"success":true,"totalStudents":n,"totalStaff":staff,"totalClasses":classes.len(),
        "totalRevenue":revenue,"pendingFees":pending,"attendanceRate":rate,"revenueDistribution":dist,
        "enrollmentFunnel":{"steps":steps,"overallRate":format!("{} Admission Yield",pct(n,users))},
        "classDistribution":class_dist,"recentStudents":&students[..n.min(5)],"recentNotices":notices}),
    ))
}
