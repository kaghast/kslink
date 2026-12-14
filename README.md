# Kısalt — Hızlı ve Sade Kısa Link Uygulaması

Düşük kaynak tüketimli, SQLite veritabanlı, detaylı tıklama analizine ve Bento Grid admin paneline sahip kendi sunucunuzda barındırabileceğiniz bit.ly alternatifi.

## Özellikler

- **Yalnızca Admin Link Oluşturma**: Admin girişi yapmadan yeni kısa link oluşturulamaz.
- **Yapıştır-Anında Kısalt ve Özelleştir**: Uzun linki yapıştırdığınız anda kısa link anında oluşur; kısa link değişmeden son geçerlilik tarihi, şifre koruması, maksimum tıklama/indirme limiti, başlık veya isteğe bağlı özel kısa ad ekleyebilirsiniz.
- **Detaylı Tıklama Analizi**: Günlük grafik, yönlendiren kaynaklar (referrer), cihaz türü, işletim sistemi, tarayıcı, ülke, dil, IP kayıtları ve CSV dışa aktarma.
- **QR Kodu**: Her kısa link için anında yüksek çözünürlüklü QR kodu oluşturma ve PNG indirme.
- **Sade Bento Grid Admin Paneli**: Tek admin ile tüm linkleri görüntüleme, düzenleme, duraklatma, tıklama sıfırlama ve silme.

## Coolify ile Public GitHub Repo Üzerinden Kurulum

1. Bu projeyi public bir GitHub deposuna yükleyin.
2. Coolify panelinde **New Resource → Public Repository** seçin ve GitHub depo adresinizi girin.
3. **Build Pack** olarak **Dockerfile** seçin ve port olarak **3000** ayarlayın.
4. **Veri Kalıcılığı (Redeploy’da Veriler Silinmez)**:
   - **Docker Compose** ile kurduğunuzda `docker-compose.yml` içindeki `kisalt_data:/app/data` kalıcı volume’u Coolify tarafından otomatik oluşturulur ve her redeploy’da korunur.
   - **Dockerfile** build pack kullanıyorsanız Coolify’da **Storages** sekmesinden Destination Path: `/app/data` olarak kalıcı disk ekleyin.
   - Uygulama kapanırken (`SIGTERM`) SQLite WAL kayıtlarını otomatik olarak diske işler (`wal_checkpoint(TRUNCATE)`).
5. **Environment Variables** sekmesinde aşağıdaki değişkenleri tanımlayın:

```env
PORT=3000
DATA_DIR=/app/data
ADMIN_USERNAME=kemalsahincom
ADMIN_PASSWORD=buraya_admin_sifrenizi_yazin
```

6. Alan adınızı (ör. `https://kisa.alanadiniz.com`) bağlayıp **Deploy** butonuna tıklayın.

> Not: `ADMIN_PASSWORD` değişkenini ayarlamadan başlatırsanız ilk girişte tek seferlik admin şifre belirleme ekranı açılır ve şifreniz güvenli şekilde hashlenerek `/app/data/kisalt.sqlite` içine kaydedilir.
