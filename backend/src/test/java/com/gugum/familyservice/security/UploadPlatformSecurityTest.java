package com.gugum.familyservice.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:platform_upload;DB_CLOSE_DELAY=-1;MODE=PostgreSQL", "app.security.public-origin=https://lab.example.test", "app.security.logout-url=https://lab.example.test/logout", "app.security.bootstrap-owner-subject=9999999999999999999999999999999999999999999999999999999999999999"})
@AutoConfigureMockMvc
@ActiveProfiles({"test", "platform"})
class UploadPlatformSecurityTest {
    @Autowired MockMvc mvc;

    @Test
    void uploadRequiresCsrfAndExactOrigin() throws Exception {
        String subject = "1".repeat(64);
        var csrf = mvc.perform(get("/api/auth/csrf").header("X-authentik-uid", subject)
                .header("X-authentik-email", "upload@example.test").header("X-authentik-groups", "gugum-users"))
                .andExpect(status().isOk()).andReturn().getResponse().getCookie("XSRF-TOKEN");
        String path = "/api/collections/99999/memories/1/assets/missing/upload";
        mvc.perform(put(path).header("X-authentik-uid", subject)
                .header("X-authentik-email", "upload@example.test").header("X-authentik-groups", "gugum-users")
                .header("Origin", "https://lab.example.test").content(new byte[] {1}))
                .andExpect(status().isForbidden());
        mvc.perform(put(path).header("X-authentik-uid", subject)
                .header("X-authentik-email", "upload@example.test").header("X-authentik-groups", "gugum-users")
                .header("Origin", "https://evil.example.test").cookie(csrf).header("X-XSRF-TOKEN", csrf.getValue())
                .content(new byte[] {1})).andExpect(status().isForbidden());
    }
}
