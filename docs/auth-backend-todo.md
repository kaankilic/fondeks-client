# Auth — api.fondeks.com tarafında yapılması gerekenler

Bu dosya, client'ın `users`/`sessions` tablolarına bağımlılığını sıfırlamak ve login/signup akışının tamamını api.fondeks.com üzerinden yürütmek için backend'de yapılması gereken işleri listeler. Client'ın şu anki durumu:

- `signInAction`, `signUpAction`, `deleteAccountAction` ve OAuth callback hâlâ yerel `users` / `sessions` tablolarını okuyup yazıyor.
- Google signup'ın "yeni kullanıcı oluşturma" adımı `POST https://api.fondeks.com/user` çağrısına taşındı ama kullanıcı sonrasında `/giris`'e düşürülüyor ve orada yine yerel DB'ye gidiyor.
- Session cookie'si yerel `sessions` tablosundaki SHA-256 hash'e bağlı. Backend session üretmeden client oturum açamıyor.

Hedef: client sadece backend'in döndürdüğü opak bir session token'ını cookie'ye koyacak; kullanıcı doğrulamayı, consent kaydını ve hesap yaşam döngüsünü backend yönetecek.

---

## 1. `POST /user` — mevcut endpoint, sözleşmeyi netleştir

Şu an client şu payload'u gönderiyor:

```json
{ "name": "string|''", "email": "string" }
```

Yapılması gerekenler:

- **Idempotent davranış**: aynı `email` ile ikinci çağrı 2xx dönmeli (409 değil). Client race koşulunda retry edebilsin. Mevcut kayıt varsa güncelleme yapma, sadece "var" olarak dön.
- **Google signup consent'leri**: yeni alanlar kabul et ve kalıcılaştır — `termsAcceptedAt`, `kvkkAcknowledgedAt`, `ageConfirmedAt`, `marketingConsentAt` (sonuncusu nullable). Client zaten bu dört alanı topluyor, ama henüz göndermiyor. Endpoint sözleşmesini güncelle, client'a da ekleyeceğiz.
- **Google kimlik bilgisi**: opsiyonel `googleId` (`sub` claim'i) ve `authProvider: "google" | "password"` alanları. Aynı e-posta için ikinci bir provider gelirse hesabı birleştir (link), yeni kayıt açma.
- **Response**: en azından `{ id: string, email: string }`. İleride session mint etmek istersek buradan token da dönebiliriz (aşağıda ayrı endpoint var).

---

## 2. `POST /auth/signup` — parola ile kayıt (yeni)

Şu an `signUpAction` yerel DB'ye scrypt hash yazıyor. Backend'e taşı.

**Request**:
```json
{
  "name": "string",
  "email": "string",
  "password": "string",
  "termsAcceptedAt": "ISO-8601",
  "kvkkAcknowledgedAt": "ISO-8601",
  "ageConfirmedAt": "ISO-8601",
  "marketingConsentAt": "ISO-8601 | null"
}
```

**Davranış**:
- Parolayı sunucuda hash'le (argon2id tercih, scrypt kabul). Hash algoritması ve parametreleri backend'de kalır, client hash üretmez.
- E-posta çakışmasında `409 { error: "email_taken" }`.
- Başarıda otomatik session aç ve `Set-Cookie` ile token döndür (aşağıdaki session modeli).

**Response (başarı)**:
```json
{ "user": { "id": "uuid", "email": "...", "name": "..." } }
```
Session cookie HttpOnly olarak aynı response'ta geliyor.

---

## 3. `POST /auth/signin` — parola ile giriş (yeni)

**Request**:
```json
{ "email": "string", "password": "string" }
```

**Davranış**:
- Kullanıcı yoksa veya parola hash'i eşleşmezse `401 { error: "bad_credentials" }`. İki hatayı ayırma — enumeration'a karşı.
- Google-only hesap (parolası olmayan) için de aynı 401. Mevcut client zaten bunu bekliyor.
- Başarıda session cookie bas.

**Response**: `/auth/signup` ile aynı şekil.

---

## 4. Session modeli

Client şu an cookie'yi kendi üretip hash'ini yerel tabloya yazıyor. Backend'in bu sorumluluğu alması gerekiyor.

Önerilen yaklaşım — **opak session token**, server-side store:

- Token: 32 byte random, base64url. HttpOnly cookie olarak yaz: `fondeks_session`, `SameSite=Lax`, `Secure` (prod).
- Backend bir `sessions` tablosu tutsun: `token_hash`, `user_id`, `expires_at`, `created_at`.
- 30 gün ömür, 15 gün kalınca sliding refresh (mevcut client davranışı).

**Cookie domain**:
- Prod: `Domain=.fondeks.com` olmalı ki hem `fondeks.com` (Next app) hem `api.fondeks.com` aynı cookie'yi görsün.
- Local: cookie'yi `api.fondeks.com` kesip gönderse bile `localhost:3000` göremez — bu yüzden yerelde client'ın gelen token'ı kendi response'unda yeniden set etmesi gerekir. Pratik yol: aşağıdaki endpoint'leri çağırdıktan sonra client gelen token'ı kendi domain'inde cookie olarak basar.

Alternatif (daha basit ama daha az esnek): backend JWT döndürsün, client doğrulasın. Revocation gerektiğinde kısa ömürlü + refresh token lazım olur. Opak token + `GET /auth/me` yaklaşımı önerilen.

---

## 5. `GET /auth/me` — session doğrulama (yeni)

Client'taki `getCurrentUser` her sayfa render'ında yerel DB'ye gidiyor. Yerine:

**Request**: cookie taşıyarak gelir (veya `Authorization: Bearer` fallback).

**Response (geçerli)**:
```json
{ "user": { "id": "uuid", "email": "...", "name": "..." } }
```

**Response (geçersiz/expired)**: `401`.

- Bu endpoint sliding refresh'i de yapsın: expiry 15 gün içindeyse token'ı uzat, yeni `Set-Cookie` bas.
- Client bunu Server Component içinde çağıracak; CDN cache'lenmesin — `Cache-Control: no-store` döndür.

---

## 6. `POST /auth/signout` — oturum kapatma (yeni)

- Cookie'deki token'ı sunucu tarafında geçersiz kıl.
- `Set-Cookie: fondeks_session=; Max-Age=0` ile sil.
- Response 204.

---

## 7. Google OAuth akışı — hangi parça kimde kalacak

Şu an client:
1. `/api/auth/google/start` → Google'a yönlendiriyor (PKCE, state).
2. `/api/auth/google/callback` → ID token'ı doğruluyor, yerel DB'de `googleId` veya `email` ile arıyor, varsa session açıyor, yoksa signed `fondeks_pending_signup` cookie'si ile `/kayit/onay`'a yolluyor.
3. `/kayit/onay` → consent topluyor, `POST /user` çağırıyor, `/giris`'e yolluyor.

Backend'e taşırken en az dokunulacak yol:

- Adm 1-2 client'ta kalsın (ID token doğrulaması zaten orada güvenli — Google'dan TLS üzerinden alıyor).
- Callback bulduğu `GoogleIdentity`'yi backend'e göndersin: `POST /auth/google/exchange`.

### `POST /auth/google/exchange` (yeni)

**Request**:
```json
{ "sub": "google-sub", "email": "...", "name": "..." }
```

**Davranış**:
- Bu çağrı sadece server-to-server olmalı; client'tan direkt erişilmesin. Shared secret header (`X-Internal-Auth`) veya mTLS.
- Backend `googleId` ile kullanıcı arar. Bulursa session mint edip döner (`{ status: "signed_in", user, sessionToken }`).
- Bulamazsa, `email` ile var olan bir hesap varsa link et (googleId'yi o hesaba yaz) ve session mint et.
- Hiçbir eşleşme yoksa `{ status: "needs_consent" }` dön. Client bu durumda `fondeks_pending_signup` cookie'sini basıp `/kayit/onay`'a yollar (şu an yaptığı gibi), consent sonrası `POST /user` çağrısı yine backend'e düşer.

### `POST /user`'ı signup için güçlendir

Consent + googleId geldiğinde:
- Hesap yarat.
- Session mint et ve response'da döndür: `{ user, sessionToken }`.
- Client token'ı kendi domain'inde cookie'ye basıp `/`'a yollar — kullanıcı `/giris`'e uğramak zorunda kalmaz. Son commit'te bozulan "Google ile direkt giriş" davranışı bu sayede geri gelir.

---

## 8. `DELETE /user/me` — KVKK hesap silme (yeni)

Mevcut `deleteAccountAction` yerel DB'den siliyor, cascade session'ları temizliyor.

- Endpoint session cookie'si ile çağrılsın.
- Backend kullanıcıyı ve bağlı tüm session'ları sil.
- 204 dön.
- Client sonra kendi cookie'sini de temizleyip `/giris?silindi=1`'e yollar.

KVKK m. 11/1-e kapsamı: silme geri alınamaz olduğu için backend audit log tutsun (`user_deletions`: id, email_hash, deleted_at). E-postanın kendisini saklama, hash yeterli.

---

## 9. Parola politikaları / güvenlik gereksinimleri

Mevcut client'ın `validation.ts`'inde olan politikaları backend'e taşı ki tek doğruluk kaynağı backend olsun:

- Min 8 karakter.
- En az bir harf, bir rakam.
- E-posta lowercase normalize, trim.
- Rate limit: `/auth/signin` ve `/auth/signup` IP + email başına (örn. 10/dk).
- Brute-force koruması: aynı hesap için 5 başarısız denemeden sonra 15 dk lock.
- Parola hash: argon2id (önerilen) veya scrypt (N=2^15, r=8, p=1 — mevcut client parametreleri).

---

## 10. Observability

Client şu an auth hatalarını yutuyor; sadece `console.error`. Backend tarafında:

- `/auth/*` endpoint'leri için request log (metot, path, status, latency, user_id).
- 4xx/5xx için sentry/structured log.
- Session mint ve geçersiz kılma ayrı event olarak kaydedilsin.

---

## 11. Client tarafında (bu repo) yapılacak karşılık işler — referans

Backend hazır olunca client'ta şunlar silinecek/değişecek:

- `src/db/schema/auth.ts` — `users`, `sessions` tabloları ve 0020/0021 migrasyonları gereksiz olur.
- `src/lib/auth/password.ts`, `password-strength.ts` — hash işleri backend'de.
- `src/lib/auth/session.ts` — `createSession`/`destroySession` artık fetch ile backend çağırır; `getCurrentUser` `/auth/me`'ye gider.
- `signInAction`, `signUpAction`, `completeGoogleSignupAction`, `deleteAccountAction` — hepsi fetch ile backend'e proxy olur, response'daki `Set-Cookie`'yi client'a aktarır.
- OAuth callback (`/api/auth/google/callback/route.ts`) — DB okuması gider, yerine `POST /auth/google/exchange`.
- `syncUserToApi` kaldırılır, `POST /user` doğrudan consent action'ının asıl çağrısı olur.
- `src/db/migrate.ts` auth sütunları için kullanılmaz; kalan tablolar (funds, news, vb.) bağımsız tutulabilir.

---

## Özet — backend endpoint listesi

| Metot & Path | Durum | Özet |
|---|---|---|
| `POST /user` | Var — genişletilecek | Idempotent user upsert, consent + googleId alır, opsiyonel session döner |
| `POST /auth/signup` | Yeni | Parola ile kayıt + session |
| `POST /auth/signin` | Yeni | Parola ile giriş + session |
| `POST /auth/google/exchange` | Yeni | Doğrulanmış Google identity için session veya needs_consent |
| `GET /auth/me` | Yeni | Session doğrulama + sliding refresh |
| `POST /auth/signout` | Yeni | Session iptali |
| `DELETE /user/me` | Yeni | KVKK hesap silme |

Backend bu yedi endpoint'i çıkardığında client'ın yerel `users`/`sessions` tablolarına ihtiyacı kalmaz ve login "her türlü" çalışır.
