use super::*;
use auth::User;
use axum::extract::{FromRequest, Multipart, Request};

pub async fn mark(
    State(app): State<App>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Json<Value>> {
    let u = auth::current(&app, &h).await?;
    u.allow(&["teacher", "staff"])?;
    let class = id(required(&v, "classId")?);
    let date = required(&v, "date")?;
    let rows = v["records"].as_array().ok_or(BAD)?;
    let mut updates = Vec::new();
    for row in rows {
        let student = id(required(row, "studentId")?);
        let status = required(row, "status")?;
        if !matches!(status, "present" | "absent" | "late" | "excused") {
            return Err(BAD);
        }
        updates.push((doc!{"class":class.clone(),"student":student,"date":date},
            doc!{"$set":{"status":status,"remarks":string(row,"remarks"),"markedBy":u.uid.clone(),"updatedAt":DateTime::now()}}));
    }
    for (filter, update) in updates {
        app.table("attendances")
            .update_one(filter, update)
            .upsert(true)
            .await?;
    }
    Ok(Json(
        json!({"success":true,"message":format!("Attendance marked for {} student(s)",rows.len())}),
    ))
}

pub async fn bulk(
    State(app): State<App>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>)> {
    let u = auth::current(&app, &h).await?;
    u.allow(&["teacher"])?;
    let mut docs = Vec::new();
    for row in v["records"].as_array().ok_or(BAD)? {
        let mut d = records::prepare("examresults", row.clone(), u.uid.clone(), true)?;
        d.insert("_id", ObjectId::new());
        docs.push(d);
    }
    if docs.is_empty() {
        return Err(BAD);
    }
    app.table("examresults").insert_many(&docs).await?;
    let results: Vec<_> = docs.into_iter().map(view).collect();
    Ok((
        StatusCode::CREATED,
        Json(json!({"success":true,"count":results.len(),"results":results})),
    ))
}

pub async fn change(
    app: &App,
    u: &User,
    c: &str,
    k: &str,
    a: &str,
    m: Method,
    v: Value,
) -> Result<Value> {
    let mut filter = by_id(k);
    let now = DateTime::now();
    let student = || required(&v, "studentId").map(id);
    let (field, update) = match (c, a, m) {
        ("students", "toggle-status", Method::PUT) => {
            u.allow(&[])?;
            let d = app
                .table(c)
                .find_one_and_update(
                    filter,
                    vec![doc! {"$set":{"isActive":{"$not":[{"$ifNull":["$isActive",true]}]}}}],
                )
                .return_document(ReturnDocument::After)
                .await?
                .ok_or(MISSING)?;
            return Ok(json!({"success":true,"isActive":d.get_bool("isActive").unwrap_or(false)}));
        }
        ("assignments", "grade", Method::PUT) => {
            u.allow(&["teacher"])?;
            filter.insert("submissions.student", student()?);
            (
                "assignment",
                doc! {"$set":{"submissions.$.marks":number(&v["marks"]),"submissions.$.remarks":string(&v,"remarks")}},
            )
        }
        ("fees", "pay", Method::PUT) => {
            u.allow(&["staff"])?;
            (
                "fee",
                doc! {"$set":{"status":"paid","paidDate":now,"paymentMode":v["paymentMode"].as_str().unwrap_or("cash")}},
            )
        }
        ("payrolls", "process", Method::PUT) => {
            u.allow(&["staff"])?;
            ("payroll", doc! {"$set":{"status":"paid","paidDate":now}})
        }
        ("leaves", "status", Method::PUT) => {
            u.allow(&["staff"])?;
            let status = required(&v, "status")?;
            if !matches!(status, "approved" | "rejected" | "pending") {
                return Err(BAD);
            }
            (
                "leave",
                doc! {"$set":{"status":status,"remarks":string(&v,"remarks"),"approvedBy":u.uid.clone()}},
            )
        }
        ("librarybooks", "borrow", Method::POST) => {
            u.allow(&["staff"])?;
            filter.insert("availableCopies", doc! {"$gt":0});
            (
                "book",
                doc! {"$push":{"borrowedBy":{"student":student()?,"dueDate":required(&v,"dueDate")?,"borrowedAt":now}},"$inc":{"availableCopies":-1}},
            )
        }
        ("librarybooks", "return", Method::POST) => {
            u.allow(&["staff"])?;
            filter.insert(
                "borrowedBy",
                doc! {"$elemMatch":{"student":student()?,"returnedAt":null}},
            );
            (
                "book",
                doc! {"$set":{"borrowedBy.$.returnedAt":now},"$inc":{"availableCopies":1}},
            )
        }
        ("hostels", "allocate", Method::POST) => {
            u.allow(&["staff"])?;
            filter.insert(
                "$expr",
                doc! {"$lt":[{"$size":{"$ifNull":["$occupants",[]]}},"$capacity"]},
            );
            let pipeline = vec![
                doc! {"$set":{"occupants":{"$setUnion":[{"$ifNull":["$occupants",[]]},{"$literal":[student()?]}]}}},
                doc! {"$set":{"isAvailable":{"$lt":[{"$size":"$occupants"},"$capacity"]}}},
            ];
            app.table(c)
                .find_one_and_update(filter, pipeline)
                .await?
                .ok_or(Error(400, "Room full or unavailable"))?;
            return Ok(json!({"success":true,"message":"Student allocated to room"}));
        }
        _ => return Err(MISSING),
    };
    let row = app
        .table(c)
        .find_one_and_update(filter, update)
        .return_document(ReturnDocument::After)
        .await?
        .ok_or(if c == "librarybooks" {
            Error(400, "No available copy or active loan")
        } else {
            MISSING
        })?;
    let result = view(row);
    Ok(json!({"success":true,(field):result,"availableCopies":result["availableCopies"]}))
}

pub async fn submit(
    State(app): State<App>,
    Path(k): Path<String>,
    req: Request,
) -> Result<Json<Value>> {
    let u = auth::current(&app, req.headers()).await?;
    u.allow(&["student"])?;
    let profile = view(u.student(&app).await?);
    let sid = required(&profile, "_id")?;
    let mut file = None;
    let mut v = json!({});
    if req
        .headers()
        .get("content-type")
        .and_then(|x| x.to_str().ok())
        .unwrap_or("")
        .starts_with("multipart/")
    {
        let mut form = Multipart::from_request(req, &app).await.map_err(|_| BAD)?;
        while let Some(field) = form.next_field().await.map_err(|_| BAD)? {
            let name = field.name().unwrap_or_default().to_owned();
            if name == "file" {
                let bytes = field.bytes().await.map_err(|_| BAD)?;
                if bytes.len() > 10 * 1024 * 1024 {
                    return Err(Error(413, "File exceeds 10 MB"));
                }
                file = Some(bytes);
            } else if matches!(name.as_str(), "studentId" | "fileUrl") {
                v[name] = json!(field.text().await.map_err(|_| BAD)?);
            }
        }
    } else {
        v = Json::<Value>::from_request(req, &app)
            .await
            .map_err(|_| BAD)?
            .0;
    }
    if sid != required(&v, "studentId")? {
        return Err(DENIED);
    }
    let tasks = app.table("assignments");
    let existing = tasks.find_one(by_id(&k)).await?.ok_or(MISSING)?;
    let mut filter = by_id(&k);
    filter.insert(
        "submissions",
        existing.get("submissions").cloned().unwrap_or(Bson::Null),
    );
    let mut entries = existing
        .get_array("submissions")
        .cloned()
        .unwrap_or_default();
    let url = if let Some(bytes) = file {
        let key = ObjectId::new();
        let data = mongodb::bson::Binary {
            subtype: mongodb::bson::spec::BinarySubtype::Generic,
            bytes: bytes.to_vec(),
        };
        app.table("uploads")
            .insert_one(doc! {"_id":key,"owner":u.uid,"data":data})
            .await?;
        key.to_hex()
    } else {
        required(&v, "fileUrl")?.to_owned()
    };
    let submission = Bson::Document(
        doc! {"student":id(sid),"fileUrl":url,"submittedAt":DateTime::now(),"isSubmitted":true},
    );
    if let Some(entry) = entries
        .iter_mut()
        .find(|e| e.as_document().and_then(|d| d.get("student")) == Some(&id(sid)))
    {
        *entry = submission;
    } else {
        entries.push(submission)
    }
    if tasks
        .update_one(filter, doc! {"$set":{"submissions":entries}})
        .await?
        .matched_count
        == 0
    {
        return Err(Error(409, "Please retry submission"));
    }
    Ok(Json(
        json!({"success":true,"message":"Assignment submitted"}),
    ))
}
pub async fn download(
    State(app): State<App>,
    Path(k): Path<String>,
    h: HeaderMap,
) -> Result<Response> {
    let u = auth::current(&app, &h).await?;
    let mut filter = doc! {"_id":id(&k)};
    if u.allow(&["teacher"]).is_err() {
        filter.insert("owner", u.uid);
    }
    let d = app
        .table("uploads")
        .find_one(filter)
        .await?
        .ok_or(MISSING)?;
    let bytes = d.get_binary_generic("data").map_err(|_| INTERNAL)?.to_vec();
    Ok((
        [
            ("content-type", "application/octet-stream"),
            ("content-disposition", "attachment"),
        ],
        bytes,
    )
        .into_response())
}
