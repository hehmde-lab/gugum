package com.gugum.familyservice.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AuthControllerTest {

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AppUserRepository users;
    @Autowired private PasswordEncoder passwordEncoder;

    @Test
    void ownerCanLogInAndUseBearerTokenToCreateMemory() throws Exception {
        users.save(new AppUser("owner@gugum.test", passwordEncoder.encode("correct-horse-battery-staple"), UserRole.OWNER));

        String response = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"owner@gugum.test\",\"password\":\"correct-horse-battery-staple\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.role").value("OWNER"))
                .andReturn().getResponse().getContentAsString();

        JsonNode token = objectMapper.readTree(response).get("accessToken");
        String albumResponse = mockMvc.perform(post("/api/collections/1/albums")
                        .header("Authorization", "Bearer " + token.asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Protected album\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long albumId = objectMapper.readTree(albumResponse).get("id").asLong();

        mockMvc.perform(post("/api/collections/1/memories")
                        .header("Authorization", "Bearer " + token.asText())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"A protected memory\",\"description\":\"Only an owner may create this.\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.createdByEmail").value("owner@gugum.test"));
    }
}
