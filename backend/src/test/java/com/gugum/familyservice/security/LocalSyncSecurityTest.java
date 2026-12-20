package com.gugum.familyservice.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class LocalSyncSecurityTest {
    @Test
    @WithMockUser(roles = "OWNER")
    void localOwnersCannotUseSync(@Autowired MockMvc mvc) throws Exception {
        mvc.perform(get("/api/me/sync")).andExpect(status().isForbidden());
        mvc.perform(post("/api/me/sync/installations").header("X-Platform-Mobile", "gugum-mobile"))
                .andExpect(status().isForbidden());
    }
}
